-- FLOW-1443: the forecasts and the recurring reads got 9 to 51 ms slower after FLOW-1435, FLOW-1436 and FLOW-1439. Each
-- one added work to every call, and two of them did it twice. The answers do not change; each read does the work once.
--
-- 1. FLOW-1435 (private.loan_escrow_ahead): company_forecast, project_forecast and loan_outlooks called it twice per loan,
--    once for paymentMinor and once for escrowMinor, and each call costs about 0.17 ms before it reads a row (a SQL
--    function that sets search_path is not inlined). Each now calls it once per loan, in a lateral that Postgres does
--    not fold back into the two uses (offset 0), and not at all for a loan with no payment change: the function
--    returns the loan's own escrow for such a loan, so the lateral says so with one index probe.
-- 2. FLOW-1439 (private.recurring_charges): the charges that pay a loan, each expense charge's latest loan month and the
--    loan it pays that month each joined every line of the company to the loan parts, in a nested loop with one index
--    probe a line (charge_month alone: 1,443 probes at Flow QA). The lines that have a loan part, with the loan, are
--    now read once (loan_lines) and the three read that. The rows are the same: loan_charges is the distinct charges of
--    the loan lines, charge_month the latest month of the expense ones, charge_loan their one loan (the having keeps a
--    charge with a single loan, so which loan array_agg takes first does not matter).
-- Patches the live bodies by anchors that must match once; no table, grant or signature changes.
-- supabase/tests/database/flow_1443_forecast_speed.test.sql pins the answers.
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

-- ---------------------------------------------------------------------------
-- 1. The escrow in force, once per loan.
-- ---------------------------------------------------------------------------
do $escrow$
declare
  def text;
begin
  -- company_forecast and project_forecast: the loans of the forecast's currency.
  def := pg_get_functiondef('public.company_forecast(text[], text, date)'::regprocedure);
  def := pg_temp.swap(def, $a$      'paymentMinor', l.payment_minor - l.escrow_minor + private.loan_escrow_ahead(l.id, l.escrow_minor, today),
      'escrowMinor', private.loan_escrow_ahead(l.id, l.escrow_minor, today),$a$,
    $b$      'paymentMinor', l.payment_minor - l.escrow_minor + ea.escrow_minor,
      'escrowMinor', ea.escrow_minor,$b$);
  def := pg_temp.swap(def, $a$  from public.loans l
  left join public.loan_balances b on b.loan_id = l.id
$a$, $b$  from public.loans l
  -- FLOW-1443: once per loan; offset 0 keeps it one call, not one for each use above. A loan with no change has its own.
  cross join lateral (
    select case when exists (select 1 from public.loan_payment_changes c where c.loan_id = l.id)
      then private.loan_escrow_ahead(l.id, l.escrow_minor, today) else l.escrow_minor end as escrow_minor
    offset 0
  ) ea
  left join public.loan_balances b on b.loan_id = l.id
$b$);
  execute def;

  def := pg_get_functiondef('public.project_forecast(uuid, text, date, text)'::regprocedure);
  def := pg_temp.swap(def, $a$      'paymentMinor', l.payment_minor - l.escrow_minor + private.loan_escrow_ahead(l.id, l.escrow_minor, today),
      'escrowMinor', private.loan_escrow_ahead(l.id, l.escrow_minor, today),$a$,
    $b$      'paymentMinor', l.payment_minor - l.escrow_minor + ea.escrow_minor,
      'escrowMinor', ea.escrow_minor,$b$);
  def := pg_temp.swap(def, $a$  from public.loans l
  left join public.loan_balances b on b.loan_id = l.id
$a$, $b$  from public.loans l
  -- FLOW-1443: once per loan; offset 0 keeps it one call, not one for each use above. A loan with no change has its own.
  cross join lateral (
    select case when exists (select 1 from public.loan_payment_changes c where c.loan_id = l.id)
      then private.loan_escrow_ahead(l.id, l.escrow_minor, today) else l.escrow_minor end as escrow_minor
    offset 0
  ) ea
  left join public.loan_balances b on b.loan_id = l.id
$b$);
  execute def;

  -- loan_outlooks: p_today may be null (today in Israel).
  def := pg_get_functiondef('public.loan_outlooks(date)'::regprocedure);
  def := pg_temp.swap(def, $a$          'paymentMinor', l.payment_minor - l.escrow_minor + private.loan_escrow_ahead(l.id, l.escrow_minor,
            coalesce(p_today, (now() at time zone 'Asia/Jerusalem')::date)),
          'escrowMinor', private.loan_escrow_ahead(l.id, l.escrow_minor,
            coalesce(p_today, (now() at time zone 'Asia/Jerusalem')::date)),$a$,
    $b$          'paymentMinor', l.payment_minor - l.escrow_minor + ea.escrow_minor,
          'escrowMinor', ea.escrow_minor,$b$);
  def := pg_temp.swap(def, $a$    from public.loans l
    join public.loan_schedule_meta m on m.loan_id = l.id and m.state = 'built'
$a$, $b$    from public.loans l
    -- FLOW-1443: once per loan; offset 0 keeps it one call, not one for each use above. A loan with no change has its own.
    cross join lateral (
      select case when exists (select 1 from public.loan_payment_changes c where c.loan_id = l.id)
        then private.loan_escrow_ahead(l.id, l.escrow_minor, coalesce(p_today, (now() at time zone 'Asia/Jerusalem')::date))
        else l.escrow_minor end as escrow_minor
      offset 0
    ) ea
    join public.loan_schedule_meta m on m.loan_id = l.id and m.state = 'built'
$b$);
  execute def;
end
$escrow$;

-- ---------------------------------------------------------------------------
-- 2. The loan parts, joined to the lines once.
-- ---------------------------------------------------------------------------
do $charges$
declare
  def text := pg_get_functiondef('private.recurring_charges(uuid,date,boolean,boolean)'::regprocedure);
begin
  def := pg_temp.swap(def, $a$  -- The charges that pay a loan: any of the charge's lines is split into loan parts.
  loan_charges as (
    select distinct l.direction, l.party_id, l.currency, l.stream_project
    from lines l
    where exists (
      select 1 from private.loan_parts ls
      where ls.company_id = p_company and ls.transaction_id = l.id
    )
  ),
$a$, $b$  -- FLOW-1443: the lines that have a loan part, each with its loan, read once. The three CTEs below read them: before,
  -- each joined every line to the loan parts on its own.
  loan_lines as materialized (
    select l.id, l.direction, l.party_id, l.currency, l.stream_project, l.doc_date, ls.loan_id
    from lines l
    join (select p.transaction_id, p.loan_id from private.loan_parts p where p.company_id = p_company) ls
      on ls.transaction_id = l.id
  ),
  -- The charges that pay a loan: any of the charge's lines is split into loan parts.
  loan_charges as (
    select distinct l.direction, l.party_id, l.currency, l.stream_project
    from loan_lines l
  ),
$b$);
  def := pg_temp.swap(def, $a$    from lines l
    join private.loan_parts ls on ls.company_id = p_company and ls.transaction_id = l.id
    where l.direction = 'expense'
$a$, $b$    from loan_lines l
    where l.direction = 'expense'
$b$);
  def := pg_temp.swap(def, $a$    select cm.direction, cm.party_id, cm.currency, cm.stream_project, (array_agg(ls.loan_id))[1] as loan_id
    from charge_month cm
    join lines l on l.direction = cm.direction and l.party_id = cm.party_id and l.currency = cm.currency
      and l.stream_project is not distinct from cm.stream_project and date_trunc('month', l.doc_date) = cm.month
    join private.loan_parts ls on ls.company_id = p_company and ls.transaction_id = l.id
    group by cm.direction, cm.party_id, cm.currency, cm.stream_project
    having count(distinct ls.loan_id) = 1
$a$, $b$    select cm.direction, cm.party_id, cm.currency, cm.stream_project, (array_agg(l.loan_id))[1] as loan_id
    from charge_month cm
    join loan_lines l on l.direction = cm.direction and l.party_id = cm.party_id and l.currency = cm.currency
      and l.stream_project is not distinct from cm.stream_project and date_trunc('month', l.doc_date) = cm.month
    group by cm.direction, cm.party_id, cm.currency, cm.stream_project
    having count(distinct l.loan_id) = 1
$b$);
  execute def;
end
$charges$;

revoke all on function private.recurring_charges(uuid, date, boolean, boolean) from public, anon, authenticated;

commit;
