-- FLOW-1439 (decision 0283). A recurring charge that pays a loan expects that month's payment from the loan's
-- schedule: the row due in the month, principal and interest plus the escrow in force on its date (0281), so an
-- escrow change from a date moves the charge's usual amount from that month on with nothing typed, and a month
-- before it keeps the payment then. The loan is the one the charge's latest loan line pays (its parts, decision
-- 0189), while it is open and has a row due in the month; else the median as before. The owner's usual amount still
-- wins (set_payment_amount), and a charge on another pace than monthly keeps its cycle's median.
-- typical_amount_source stays 'computed' (not the owner's), so no reader's values change.
-- Patches private.recurring_charges by anchors that must match once; recurring_parties and every reader follow.
-- Changes no table and no grant.
begin;

set local lock_timeout = '5s';

create or replace function pg_temp.swap(p_def text, p_from text, p_to text)
returns text
language plpgsql
immutable
as $$
begin
  if (char_length(p_def) - char_length(replace(p_def, p_from, ''))) / char_length(p_from) <> 1 then
    raise exception 'anchor not found exactly once: %', left(p_from, 80);
  end if;
  return replace(p_def, p_from, p_to);
end;
$$;

do $charges$
declare
  def text := pg_get_functiondef('private.recurring_charges(uuid,date,boolean,boolean)'::regprocedure);
begin
  def := pg_temp.swap(def, $a$  seen as (
    select c.*,$a$, $b$  -- FLOW-1439: the loan each expense charge pays: its lines split to a loan in the latest month that has any. A
  -- charge paying two loans that month (one servicer, two loans) keeps its computed amount.
  charge_month as (
    select l.direction, l.party_id, l.currency, l.stream_project, max(date_trunc('month', l.doc_date)) as month
    from lines l
    join private.loan_parts ls on ls.company_id = p_company and ls.transaction_id = l.id
    where l.direction = 'expense'
    group by l.direction, l.party_id, l.currency, l.stream_project
  ),
  charge_loan as (
    select cm.direction, cm.party_id, cm.currency, cm.stream_project, (array_agg(ls.loan_id))[1] as loan_id
    from charge_month cm
    join lines l on l.direction = cm.direction and l.party_id = cm.party_id and l.currency = cm.currency
      and l.stream_project is not distinct from cm.stream_project and date_trunc('month', l.doc_date) = cm.month
    join private.loan_parts ls on ls.company_id = p_company and ls.transaction_id = l.id
    group by cm.direction, cm.party_id, cm.currency, cm.stream_project
    having count(distinct ls.loan_id) = 1
  ),
  -- Its payment due this month, while the loan is open: the schedule row's principal, interest and escrow.
  loan_due as (
    select cl.direction, cl.party_id, cl.currency, cl.stream_project, max(r.payment_minor) as payment_minor
    from charge_loan cl
    cross join bounds b
    join public.loans ln on ln.company_id = p_company and ln.id = cl.loan_id and ln.status = 'open'
      and ln.currency = cl.currency
    join public.loan_schedule_rows r on r.company_id = p_company and r.loan_id = cl.loan_id
      and r.due_date >= b.this_month and r.due_date < (b.this_month + interval '1 month')::date
    group by cl.direction, cl.party_id, cl.currency, cl.stream_project
  ),
  seen as (
    select c.*,$b$);
  def := pg_temp.swap(def, $a$  select p.direction, p.party_id, p.currency, p.months_seen, p.typical_day, p.typical_amount_minor,$a$,
    $b$  select p.direction, p.party_id, p.currency, p.months_seen, p.typical_day,
    -- FLOW-1439: a monthly charge paying a loan expects the loan's payment due this month, unless the owner set one.
    case
      when p.amount_source = 'computed' and p.pace = 'month' and ld.payment_minor is not null then -ld.payment_minor
      else p.typical_amount_minor
    end,$b$);
  def := pg_temp.swap(def, $a$  left join picks pk on pk.ord = p.ord
  left join charge_lines cl$a$, $b$  left join picks pk on pk.ord = p.ord
  left join loan_due ld on ld.direction = p.direction and ld.party_id = p.party_id and ld.currency = p.currency
    and ld.stream_project is not distinct from p.stream_project
  left join charge_lines cl$b$);
  execute def;
end
$charges$;

revoke all on function private.recurring_charges(uuid, date, boolean, boolean) from public, anon, authenticated;

comment on function private.recurring_charges(uuid, date, boolean, boolean) is
  'FLOW-1320, FLOW-1439. Every recurring charge private.recurring_parties detects, in its order (ord), whether recurring_parties lists it (listed: not over) and, with p_lines, its lines'' ids (line_ids). A monthly charge paying an open loan expects the loan''s payment due this month (unless the owner set the amount). recurring_parties is its listed rows.';

commit;
