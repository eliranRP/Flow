-- FLOW-1442: Home reads recurring_changes (the 20% changes, FLOW-415) and recurring_amount_changes (more than 1% or 5
-- units, FLOW-1436) on every cold start, and each one runs private.recurring_parties, the heaviest recurring query,
-- so Home made two passes of it for two lists of one set of arrivals. recurring_changes_both returns both lists in one
-- answer from one pass: {"changes": <recurring_changes' answer>, "amount_changes": <recurring_amount_changes' answer>}.
-- The bodies are the live ones (recurring_arrivals_json with its changes filter, and recurring_amount_changes with
-- FLOW-876's cap), reading the one `parties` CTE where each read recurring_parties itself. recurring_changes and
-- recurring_amount_changes stay as they are: the Recurring screen, the amount-changes screen and flow-mcp read them.
-- supabase/tests/database/flow_1442_recurring_both.test.sql pins each half to its read's answer.
begin;

set local lock_timeout = '5s';

create function public.recurring_changes_both(p_today date default null)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $function$
declare
  cid uuid;
  today date;
begin
  cid := private.readable_company_id();
  if cid is null then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  today := coalesce(p_today, private.flow_today());
  return (
    with parties as materialized (
      select * from private.recurring_parties(cid, today)
    ),
    -- recurring_changes: private.recurring_arrivals, then recurring_arrivals_json(.., true).
    arrivals as (
      select r.direction, r.party_id, r.currency, r.this_month_minor as amount_minor, r.typical_amount_minor,
        round((abs(r.this_month_minor) - abs(r.typical_amount_minor)) * 100.0 / abs(r.typical_amount_minor))::integer
          as change_percent,
        r.typical_day, r.this_month_transaction_id as transaction_id, r.project_id, r.category_id, r.source, r.pace,
        r.months_seen = 0 as first_month, r.this_month_line_count as line_count
      from parties r
      where r.seen_this_month and r.typical_amount_minor <> 0
        and (r.months_seen > 0 or r.typical_amount_source = 'owner')
        and r.this_month_line_count > 0
    ),
    big as (
      select coalesce(jsonb_agg(jsonb_build_object(
          'direction', a.direction,
          'party_id', a.party_id,
          'party_name', coalesce(s.name, cu.name),
          'supplier_id', s.id,
          'supplier_name', s.name,
          'currency', a.currency,
          'amount_minor', a.amount_minor,
          'typical_amount_minor', a.typical_amount_minor,
          'change_percent', a.change_percent,
          'changed', a.changed,
          'typical_day', a.typical_day,
          'transaction_id', a.transaction_id,
          'project_id', a.project_id,
          'project_name', p.name,
          'category_id', a.category_id,
          'category_name', c.name,
          'source', a.source,
          'pace', a.pace,
          'alert_key', a.transaction_id::text,
          'line_count', a.line_count
        ) order by
          abs(a.change_percent) desc,
          a.direction = 'income', coalesce(s.name, cu.name), p.name, a.party_id), '[]'::jsonb) as v
      from (
        select ar.*,
          abs(abs(ar.amount_minor) - abs(ar.typical_amount_minor)) * 5 >= abs(ar.typical_amount_minor)
            and not ar.first_month as changed
        from arrivals ar
      ) a
      left join public.suppliers s on a.direction = 'expense' and s.company_id = cid and s.id = a.party_id
      left join public.customers cu on a.direction = 'income' and cu.company_id = cid and cu.id = a.party_id
      left join public.projects p on p.company_id = cid and p.id = a.project_id
      left join public.categories c on c.company_id = cid and c.id = a.category_id
      where coalesce(s.id, cu.id) is not null
        and (a.changed and not exists (
          select 1 from public.recurring_dismissals x
          where x.user_id = auth.uid() and x.company_id = cid and x.kind = 'change'
            and x.alert_key = a.transaction_id::text
        ))
    ),
    -- recurring_amount_changes, from the same parties.
    changed as (
      select r.direction, r.party_id, r.currency, r.this_month_minor as amount_minor, r.typical_amount_minor,
        round((abs(r.this_month_minor) - abs(r.typical_amount_minor)) * 100.0 / abs(r.typical_amount_minor))::integer
          as change_percent,
        r.this_month_transaction_id as transaction_id, r.project_id, r.this_month_line_count as line_count,
        abs(r.this_month_minor) - abs(r.typical_amount_minor) as difference_minor,
        r.typical_amount_source, t.doc_date
      from parties r
      join public.transactions t on t.company_id = cid and t.id = r.this_month_transaction_id
      where r.seen_this_month and r.typical_amount_minor <> 0 and r.this_month_line_count > 0
        and r.months_seen > 0
        and abs(abs(r.this_month_minor) - abs(r.typical_amount_minor))
          > greatest(abs(r.typical_amount_minor) / 100, 500)
        and not exists (
          select 1 from public.recurring_dismissals x
          where x.user_id = auth.uid() and x.company_id = cid and x.kind = 'change'
            and x.alert_key = r.this_month_transaction_id::text
        )
      -- FLOW-876: a cap.
      order by abs(abs(r.this_month_minor) - abs(r.typical_amount_minor)) desc, r.direction = 'income', r.party_id,
        r.this_month_transaction_id
      limit 501
    ),
    loan_of as (
      select distinct on (c.transaction_id) c.transaction_id, lp.loan_id
      from changed c
      join private.loan_parts lp on lp.company_id = cid and lp.transaction_id = c.transaction_id
      group by c.transaction_id, lp.loan_id
      order by c.transaction_id, sum(lp.amount_minor) desc, lp.loan_id
    ),
    previous as (
      select distinct on (lo.transaction_id) lo.transaction_id, pt.id as previous_id
      from loan_of lo
      join public.transactions cur on cur.id = lo.transaction_id
      join private.loan_parts pp on pp.company_id = cid and pp.loan_id = lo.loan_id
      join public.transactions pt on pt.company_id = cid and pt.id = pp.transaction_id
      where pt.id <> lo.transaction_id
        and pt.removed_at is null and pt.line_status = 'posted'
        and (pt.doc_date, pt.created_at) < (cur.doc_date, cur.created_at)
      order by lo.transaction_id, pt.doc_date desc, pt.created_at desc, pt.id
    ),
    components as (
      select lo.transaction_id, lp.part::text as part, sum(lp.amount_minor)::bigint as amount_minor,
        sum(lp.scheduled_minor)::bigint as scheduled_minor,
        (select sum(pp.amount_minor)::bigint from private.loan_parts pp
         where pp.company_id = cid and pp.loan_id = lo.loan_id and pp.part = lp.part
           and pp.transaction_id = pr.previous_id) as previous_minor
      from loan_of lo
      join private.loan_parts lp on lp.company_id = cid and lp.transaction_id = lo.transaction_id
        and lp.loan_id = lo.loan_id
      left join previous pr on pr.transaction_id = lo.transaction_id
      group by lo.transaction_id, lo.loan_id, lp.part, pr.previous_id
    ),
    explained as (
      select distinct on (x.transaction_id) x.transaction_id, x.part
      from (
        select cp.transaction_id, cp.part,
          cp.amount_minor - coalesce(cp.previous_minor, cp.scheduled_minor) as moved,
          sum(cp.amount_minor - coalesce(cp.previous_minor, cp.scheduled_minor))
            over (partition by cp.transaction_id) as total
        from components cp
        where coalesce(cp.previous_minor, cp.scheduled_minor) is not null
      ) x
      where x.total <> 0 and sign(x.moved) = sign(x.total) and abs(x.moved) * 10 >= abs(x.total) * 9
      order by x.transaction_id, abs(x.moved) desc
    ),
    amount as (
      select coalesce(jsonb_agg(jsonb_build_object(
          'direction', c.direction,
          'party_id', c.party_id,
          'party_name', coalesce(s.name, cu.name),
          'currency', c.currency,
          'project_id', c.project_id,
          'project_name', p.name,
          'transaction_id', c.transaction_id,
          'doc_date', c.doc_date,
          'amount_minor', c.amount_minor,
          'typical_amount_minor', c.typical_amount_minor,
          'typical_amount_source', c.typical_amount_source,
          'difference_minor', c.difference_minor,
          'change_percent', c.change_percent,
          'suggested_usual_minor', abs(c.amount_minor),
          'line_count', c.line_count,
          'loan_id', lo.loan_id,
          'loan_name', l.name,
          'changed_part', e.part,
          'components', (
            select jsonb_agg(jsonb_build_object(
                'part', cp.part,
                'amount_minor', cp.amount_minor,
                'previous_minor', cp.previous_minor,
                'scheduled_minor', cp.scheduled_minor
              ) order by cp.part)
            from components cp where cp.transaction_id = c.transaction_id
          )
        ) order by abs(c.difference_minor) desc, c.direction = 'income', coalesce(s.name, cu.name), c.party_id),
        '[]'::jsonb) as v
      from changed c
      left join public.suppliers s on c.direction = 'expense' and s.company_id = cid and s.id = c.party_id
      left join public.customers cu on c.direction = 'income' and cu.company_id = cid and cu.id = c.party_id
      left join public.projects p on p.company_id = cid and p.id = c.project_id
      left join loan_of lo on lo.transaction_id = c.transaction_id
      left join public.loans l on l.company_id = cid and l.id = lo.loan_id
      left join explained e on e.transaction_id = c.transaction_id
      where coalesce(s.id, cu.id) is not null
    )
    select jsonb_build_object('changes', (select v from big), 'amount_changes', (select v from amount))
  );
end;
$function$;

revoke all on function public.recurring_changes_both(date) from public, anon;
grant execute on function public.recurring_changes_both(date) to authenticated, service_role;

comment on function public.recurring_changes_both(date) is
  'FLOW-1442. Home''s two recurring-change lists from one recurring_parties pass: {changes: recurring_changes(), amount_changes: recurring_amount_changes()}, each half the same answer as its read.';

commit;
