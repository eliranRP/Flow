-- FLOW-1436 (decision 0282). A loan payment counts as its loan's recurring charge under any payee, and a
-- changed amount is listed.
--
-- A servicer's payment came in one month under a new payee name from the bank, so the sync made a new
-- supplier. Recurring charges match by party (supplier or customer), so the charge saw no payment and the
-- line was one-off. FLOW-430's suggestion waits until the charge is late, and FLOW-1037's handover needs the
-- amount within 2%, so neither caught it. A line split to a loan is the loan's payment, whoever the bank says
-- was paid: the loan is the identity.
--
-- 1. private.loan_line_parties(company): each loan-paying expense line (loan parts; of two loans, the one it
--    pays most) that counts for another party: the loan's payee. A line's own party (after a FLOW-430 "the
--    same" answer) is the loan's payee when the line is the loan's first, or the owner said so: marked that
--    party recurring, took a handover to it (FLOW-1037), or answered "not the same" for it (FLOW-430). Any
--    other line keeps the payee of the loan's latest line before it. A servicer the owner already moved to
--    stays as it is. Nothing is merged: the supplier stays the line's everywhere else.
-- 2. private.recurring_line_parts counts such a line for the home party (a FLOW-430 "the same" answer for
--    the line's own party still comes first), so every recurring reader follows: the schedule (arrived),
--    the month's lines (recurring), arrivals and changes, expected months, missing bills, handovers.
-- 3. private.payment_party (the line page's switches and set_payment_amount) and
--    private.recurring_party_lines (a charge's lines) follow it, so a write through the line reaches the
--    charge it counts for.
-- 4. public.recurring_amount_changes(p_today): this month's arrivals that differ from the usual amount by
--    more than 1% or 5 units, whichever is larger (the change alert waits for 20%), past a charge's first
--    month, less the caller's dismissed change alerts. For a loan payment, its parts against the loan's
--    previous payment and the schedule, and the part that explains the difference.

begin;

set local lock_timeout = '5s';

-- 1. A loan-paying line's home party.
create function private.loan_line_parties(p_company uuid)
returns table(transaction_id uuid, loan_id uuid, party_id uuid)
language sql
stable
security definer
set search_path = ''
as $function$
  with paid as (
    -- Each line's loan: of two, the one it pays most, then the lowest id.
    select distinct on (lp.transaction_id) lp.transaction_id, lp.loan_id
    from private.loan_parts lp
    where lp.company_id = p_company
    group by lp.transaction_id, lp.loan_id
    order by lp.transaction_id, sum(lp.amount_minor) desc, lp.loan_id
  ),
  lines as (
    select p.transaction_id, p.loan_id, t.supplier_id, coalesce(mm.party_id, t.supplier_id) as party_id,
      row_number() over (partition by p.loan_id order by t.doc_date, t.created_at, t.id) as n
    from paid p
    join public.transactions t on t.company_id = p_company and t.id = p.transaction_id
    left join public.recurring_matches mm
      on mm.company_id = p_company and mm.direction = 'expense' and mm.same and mm.match_party_id = t.supplier_id
    where t.direction = 'expense'
      and t.supplier_id is not null
      and t.removed_at is null
      and t.line_status = 'posted'
  ),
  -- A line's party is the loan's payee when it is the loan's first, or the owner said so: marked it
  -- recurring, took a handover to it (FLOW-1037), or answered "not the same" for it (FLOW-430).
  owned as (
    select l.*,
      case when l.n = 1
        or exists (
          select 1 from public.recurring_overrides r
          where r.company_id = p_company and r.direction = 'expense' and r.party_id = l.party_id and r.recurring)
        or exists (
          select 1 from public.recurring_handovers h
          where h.company_id = p_company and h.direction = 'expense' and h.to_party_id = l.party_id and h.same)
        or exists (
          select 1 from public.recurring_matches m
          where m.company_id = p_company and m.direction = 'expense' and not m.same
            and m.match_party_id = l.supplier_id)
      then l.party_id end as payee
    from lines l
  ),
  -- Any other line keeps the payee of the loan's latest line before it that had one.
  grouped as (
    select o.*, count(o.payee) over (partition by o.loan_id order by o.n) as grp
    from owned o
  ),
  homed as (
    select g.transaction_id, g.loan_id, g.party_id,
      (max(g.payee::text) over (partition by g.loan_id, g.grp))::uuid as home
    from grouped g
  )
  select h.transaction_id, h.loan_id, h.home
  from homed h
  where h.home <> h.party_id;
$function$;

revoke all on function private.loan_line_parties(uuid) from public, anon, authenticated;

-- 2. The recurring charges' lines: a loan payment counts for its loan's home party.
create or replace function private.recurring_line_parts(p_company uuid, p_from date, p_to date)
 RETURNS TABLE(id uuid, direction txn_direction, party_id uuid, line_party_id uuid, currency text, doc_date date, created_at timestamp with time zone, amount_net bigint, project_id uuid, category_id uuid, split boolean)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  with loan_party as materialized (
    select lp.transaction_id, lp.party_id from private.loan_line_parties(p_company) lp
  ),
  lines as (
    select t.id, t.direction, coalesce(mm.party_id, lo.party_id, t.supplier_id, t.customer_id) as party_id,
      coalesce(t.supplier_id, t.customer_id) as line_party_id, t.currency,
      t.doc_date, t.created_at, t.amount_net::bigint as amount_net, t.project_id, t.category_id
    from public.transactions t
    -- FLOW-430: a party answered "the same" counts as the recurring one.
    left join public.recurring_matches mm
      on mm.company_id = t.company_id and mm.direction = t.direction and mm.same
      and mm.match_party_id = coalesce(t.supplier_id, t.customer_id)
    -- FLOW-1436: a loan payment counts as its loan's home party.
    left join loan_party lo on lo.transaction_id = t.id
    where t.company_id = p_company
      and t.removed_at is null
      and t.line_status = 'posted'
      and ((t.direction = 'expense' and t.supplier_id is not null)
        or (t.direction = 'income' and t.customer_id is not null
          and t.doc_kind in ('invoice', 'credit', 'invoice_receipt')))
      and t.doc_date >= p_from
      and t.doc_date <= p_to
  ),
  -- A split the P&L counts (pnl_lines, decision 0104): two or more parts that sum to the line, no loan split.
  split as (
    select l.id, l.direction, l.party_id, l.line_party_id, l.currency, l.doc_date, l.created_at, l.amount_net,
      l.project_id, l.category_id
    from lines l
    join private.split_parts s on s.company_id = p_company and s.transaction_id = l.id
    where not exists (select 1 from private.loan_parts ls where ls.transaction_id = l.id)
    group by l.id, l.direction, l.party_id, l.line_party_id, l.currency, l.doc_date, l.created_at, l.amount_net,
      l.project_id, l.category_id
    having count(*) >= 2 and sum(s.amount_minor) = abs(l.amount_net)
  ),
  -- The counted parts (a kept-out category never counts), each with the project it is for: its own, else
  -- the line's. Of a line's parts for one project the charge takes one: the line's own category, else the
  -- largest part.
  parts as (
    select l.id, l.direction, l.party_id, l.line_party_id, l.currency, l.doc_date, l.created_at,
      (sign(l.amount_net) * s.amount_minor)::bigint as amount_net,
      coalesce(s.project_id, l.project_id) as project_id, s.category_id,
      row_number() over (
        partition by l.id, coalesce(s.project_id, l.project_id)
        order by (s.category_id = l.category_id) desc, s.amount_minor desc, s.ordinal
      ) as pick
    from split l
    join private.split_parts s on s.company_id = p_company and s.transaction_id = l.id
    join public.categories c on c.company_id = p_company and c.id = s.category_id
    where not c.excluded_from_pnl
  )
  select l.id, l.direction, l.party_id, l.line_party_id, l.currency, l.doc_date, l.created_at, l.amount_net,
    l.project_id, l.category_id, false
  from lines l
  where not exists (select 1 from split sp where sp.id = l.id)
  union all
  select p.id, p.direction, p.party_id, p.line_party_id, p.currency, p.doc_date, p.created_at, p.amount_net,
    p.project_id, p.category_id, true
  from parts p
  where p.pick = 1;
$function$;

-- 3. The line page's party and a charge's lines follow it.
create or replace function private.payment_party(p_company uuid, p_transaction_id uuid)
returns table (direction public.txn_direction, party_id uuid, currency text, name text)
language sql
stable
security definer
set search_path = ''
as $$
  select x.direction, x.party_id, x.currency, coalesce(s.name, cu.name)
  from (
    select t.direction,
      case
        -- FLOW-430's "the same" first, then the line's loan (FLOW-1436), then its own party.
        when exists (
          select 1 from public.recurring_matches m
          where m.company_id = p_company and m.direction = t.direction and m.same
            and m.match_party_id = coalesce(t.supplier_id, t.customer_id)
        ) then private.recurring_party_of(p_company, t.direction, coalesce(t.supplier_id, t.customer_id))
        else coalesce(
          (select lo.party_id from private.loan_line_parties(p_company) lo where lo.transaction_id = t.id),
          coalesce(t.supplier_id, t.customer_id))
      end as party_id,
      t.currency
    from public.transactions t
    where t.id = p_transaction_id
      and t.company_id = p_company
      and t.removed_at is null
      and ((t.direction = 'expense' and t.supplier_id is not null)
        or (t.direction = 'income' and t.customer_id is not null))
  ) x
  left join public.suppliers s on x.direction = 'expense' and s.company_id = p_company and s.id = x.party_id
  left join public.customers cu on x.direction = 'income' and cu.company_id = p_company and cu.id = x.party_id;
$$;

create or replace function private.recurring_party_lines(p_company uuid, p_direction public.txn_direction, p_party uuid, p_currency text)
returns table(id uuid, project_id uuid)
language sql
stable
security definer
set search_path = ''
as $function$
  select t.id, t.project_id
  from public.transactions t
  left join public.recurring_matches mm
    on mm.company_id = t.company_id and mm.direction = t.direction and mm.same
    and mm.match_party_id = coalesce(t.supplier_id, t.customer_id)
  left join private.loan_line_parties(p_company) lo on p_direction = 'expense' and lo.transaction_id = t.id
  where t.company_id = p_company
    and t.direction = p_direction
    and t.currency = p_currency
    and coalesce(mm.party_id, lo.party_id, t.supplier_id, t.customer_id) = p_party
    and t.removed_at is null
    and t.line_status = 'posted'
    and (t.direction = 'expense' or t.doc_kind in ('invoice', 'credit', 'invoice_receipt'));
$function$;

revoke all on function private.recurring_party_lines(uuid, public.txn_direction, uuid, text) from public, anon, authenticated;

-- 4. This month's arrivals whose amount changed, with a loan payment's parts.
create function public.recurring_amount_changes(p_today date default null)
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
    with changed as (
      -- recurring_arrivals' rows, read from one recurring_parties call with the source beside them.
      select r.direction, r.party_id, r.currency, r.this_month_minor as amount_minor, r.typical_amount_minor,
        round((abs(r.this_month_minor) - abs(r.typical_amount_minor)) * 100.0 / abs(r.typical_amount_minor))::integer
          as change_percent,
        r.this_month_transaction_id as transaction_id, r.project_id, r.this_month_line_count as line_count,
        abs(r.this_month_minor) - abs(r.typical_amount_minor) as difference_minor,
        r.typical_amount_source, t.doc_date
      from private.recurring_parties(cid, today) r
      join public.transactions t on t.company_id = cid and t.id = r.this_month_transaction_id
      where r.seen_this_month and r.typical_amount_minor <> 0 and r.this_month_line_count > 0
        -- Past the charge's first month: an owner's amount against a first, often partial, month is no
        -- change (decision 0189).
        and r.months_seen > 0
        and abs(abs(r.this_month_minor) - abs(r.typical_amount_minor))
          > greatest(abs(r.typical_amount_minor) / 100, 500)
        and not exists (
          select 1 from public.recurring_dismissals x
          where x.user_id = auth.uid() and x.company_id = cid and x.kind = 'change'
            and x.alert_key = r.this_month_transaction_id::text
        )
    ),
    -- The arrival line's loan parts, each against the loan's previous payment (its latest posted line
    -- dated before this one) and the schedule.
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
    -- The part that explains the difference: the one whose change (from the previous payment, else the
    -- schedule) is at least 90% of the parts' total change, in the same direction.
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
    )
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
      '[]'::jsonb)
    from changed c
    left join public.suppliers s on c.direction = 'expense' and s.company_id = cid and s.id = c.party_id
    left join public.customers cu on c.direction = 'income' and cu.company_id = cid and cu.id = c.party_id
    left join public.projects p on p.company_id = cid and p.id = c.project_id
    left join loan_of lo on lo.transaction_id = c.transaction_id
    left join public.loans l on l.company_id = cid and l.id = lo.loan_id
    left join explained e on e.transaction_id = c.transaction_id
    where coalesce(s.id, cu.id) is not null
  );
end;
$function$;

revoke all on function public.recurring_amount_changes(date) from public, anon;
grant execute on function public.recurring_amount_changes(date) to authenticated, service_role;

commit;
