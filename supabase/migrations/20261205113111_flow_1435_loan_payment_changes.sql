-- FLOW-1435 (a Flow MCP agent request, decision 0281): a loan's escrow, and so its monthly payment, changes from an
-- effective date, and the schedule rows before that date keep what they were.
--
-- 1. public.loan_payment_changes (loan, effective_date, escrow_minor, note): from effective_date on, a schedule row's
--    escrow is escrow_minor; before the first change, the loan's own escrow. One per loan and date. Principal and
--    interest do not move with it: they stay driven by the principal, the rate and the rate rows, and a row's payment
--    is its interest and principal plus the escrow in force on its due date. A demand loan takes none (it has no
--    escrow), and none is dated before the loan's start; the loan's start does not move past one, and the loan does
--    not become a demand loan while it has one. Read with the loan (RLS like loan_rates); written only
--    through the functions below. Audited like the loan's other rows.
-- 2. The schedule's database port (FLOW-1306) reads them as buildLoanSchedule does (packages/shared/src/loan-schedule.ts,
--    withEscrowChanges): private.loan_schedule_escrows gives each row its escrow (refusing a bad date or two changes
--    on one date with escrow_date, a bad amount with escrow), checked after the schedule is built. private.loan_schedule
--    and private.loan_schedule_rebuild use it; the balloon and the final adjustment, the last row's payment, move
--    with that row's escrow. A loan with no change sends no escrowChanges, so its terms and terms_hash stay as they
--    were. A change's insert, update or delete rebuilds its loan's stored schedule.
-- 3. The forecasts and the Loans list's outlooks build what is left of a schedule from the balance (FLOW-1307, 1309,
--    1310, 1318) with one escrow: company_forecast, project_forecast and loan_outlooks now send the escrow in force on
--    the loan's next due date on or after today (private.loan_escrow_ahead), and the payment with it, so principal and
--    interest stay.
-- 4. MCP set_loan_payment (mcp_set_loan_payment): adds, changes (escrow, note) or removes (null escrow) the change on
--    a date. Idempotency key and the write gate. Undo kind loan_payment, by the write's id: the change goes back to
--    what it was, or conflict if it changed since. mcp_list_loans lists a loan's escrow_changes.
-- 5. The app: save_loan_payment_change (add, or change one by its id) and delete_loan_payment_change. Jev's
--    jev_loan_candidates lists each loan's escrow changes, so its match and split use the escrow due on the line's date;
--    get_project's loans carry them for the project page's next payment.
--
-- Payments already attached keep their saved parts: nothing here touches loan_splits.
-- mcp_writes' constraints, mcp_undo, mcp_refused, mcp_list_loans, get_project and the three reads are patched in place from their
-- live definitions, each anchor found exactly once, or the migration fails.
-- supabase/tests/database/flow_1435_loan_payment_changes.test.sql checks it.

begin;

set local lock_timeout = '5s';

create or replace function pg_temp.patch(p_fn text, p_from text[], p_to text[])
returns void
language plpgsql
as $$
declare
  def text := pg_get_functiondef(p_fn::regprocedure);
  i integer;
begin
  for i in 1 .. cardinality(p_from) loop
    if (length(def) - length(replace(def, p_from[i], ''))) / length(p_from[i]) <> 1 then
      raise exception '% is not the expected definition (anchor %)', p_fn, i;
    end if;
    def := replace(def, p_from[i], p_to[i]);
  end loop;
  execute def;
end;
$$;

-- ---------------------------------------------------------------------------
-- 1. The changes.
-- ---------------------------------------------------------------------------
create table public.loan_payment_changes (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies (id) on delete cascade,
  loan_id uuid not null,
  effective_date date not null,
  escrow_minor bigint not null,
  note text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (company_id, id),
  constraint loan_payment_changes_one_per_date unique (loan_id, effective_date),
  constraint loan_payment_changes_loan_fkey foreign key (company_id, loan_id)
    references public.loans (company_id, id) on delete cascade,
  -- 2^53 - 1: the schedule's port reads amounts as JSON numbers.
  constraint loan_payment_changes_escrow_chk check (escrow_minor >= 0 and escrow_minor <= 9007199254740991),
  constraint loan_payment_changes_note_chk check (note is null or char_length(note) between 1 and 200)
);

comment on table public.loan_payment_changes is
  'FLOW-1435: from effective_date on, the loan''s schedule rows take escrow_minor as their escrow (before the first, loans.escrow_minor); principal and interest do not move. Written through mcp_set_loan_payment and save_loan_payment_change. Decision 0281.';

create index loan_payment_changes_company_loan_idx on public.loan_payment_changes (company_id, loan_id, effective_date);

create trigger loan_payment_changes_touch
  before update on public.loan_payment_changes
  for each row execute function private.touch_updated_at();

alter table public.loan_payment_changes enable row level security;

create policy loan_payment_changes_select on public.loan_payment_changes
  for select to authenticated
  using (company_id = (select private.readable_company_id()));

revoke all on public.loan_payment_changes from public, anon, authenticated;
grant select on public.loan_payment_changes to authenticated;
grant select, insert, update, delete on public.loan_payment_changes to service_role;

-- A change is for a loan with a schedule, on or after its start. The loan is locked first, as every loan write does
-- (0121).
create function private.loan_payment_changes_check()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  loan_kind public.loan_kind;
  loan_start date;
begin
  select l.kind, l.start_date into loan_kind, loan_start
  from public.loans l
  where l.company_id = new.company_id and l.id = new.loan_id
  for no key update;
  if loan_kind = 'demand'::public.loan_kind then
    raise exception 'a demand loan has no escrow' using errcode = '23514';
  end if;
  if new.effective_date < loan_start then
    raise exception 'payment change before the loan start' using errcode = '23514';
  end if;
  return new;
end;
$$;

revoke all on function private.loan_payment_changes_check() from public, anon, authenticated;

create trigger loan_payment_changes_check
  before insert or update of loan_id, company_id, effective_date on public.loan_payment_changes
  for each row execute function private.loan_payment_changes_check();

create trigger loan_payment_changes_audit
  after insert or update or delete on public.loan_payment_changes
  for each row execute function private.audit_row();

-- The loan keeps them valid too: its start does not move past a change (as loans_rates_start_check keeps the rates),
-- and it does not become a demand loan while it has one (remove them first).
create function private.loans_payment_changes_check()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.kind = 'demand'::public.loan_kind and exists (
    select 1 from public.loan_payment_changes c where c.company_id = new.company_id and c.loan_id = new.id
  ) then
    raise exception 'a demand loan has no escrow' using errcode = '23514';
  end if;
  if exists (
    select 1 from public.loan_payment_changes c
    where c.company_id = new.company_id and c.loan_id = new.id and c.effective_date < new.start_date
  ) then
    raise exception 'payment change before the loan start' using errcode = '23514';
  end if;
  return new;
end;
$$;

revoke all on function private.loans_payment_changes_check() from public, anon, authenticated;

create trigger loans_payment_changes_check
  before update of start_date, kind on public.loans
  for each row
  when (new.start_date > old.start_date or (new.kind = 'demand'::public.loan_kind and old.kind <> 'demand'::public.loan_kind))
  execute function private.loans_payment_changes_check();

-- ---------------------------------------------------------------------------
-- 2. The schedule.
-- ---------------------------------------------------------------------------
-- withEscrowChanges' escrows: each due date's escrow, the latest change on or before it, else p_base. The changes are
-- checked as sortedEscrowChanges checks them, by date (a stable sort, compared as JavaScript compares strings): a date
-- that is not one, or the date of the change before it, is escrow_date; an amount that is not a safe integer at or
-- above zero is escrow.
create function private.loan_schedule_escrows(p_terms jsonb, p_due_dates text[], p_base bigint)
returns bigint[]
language plpgsql
immutable
set search_path = ''
as $$
declare
  change record;
  amount bigint;
  previous_date text;
  index integer := 0;
  change_dates text[] := '{}';
  change_amounts bigint[] := '{}';
  change_count integer;
  escrow bigint;
  escrows bigint[] := '{}';
begin
  if jsonb_typeof(p_terms -> 'escrowChanges') = 'array' then
    for change in
      select c.value, c.ordinality
      from jsonb_array_elements(p_terms -> 'escrowChanges') with ordinality c(value, ordinality)
      order by c.value ->> 'effectiveDate' collate "C", c.ordinality
    loop
      index := index + 1;
      if private.loan_schedule_parse_date(change.value ->> 'effectiveDate') is null then
        raise exception using message = 'escrow_date', errcode = '22023';
      end if;
      amount := private.loan_schedule_int(change.value -> 'escrowMinor');
      if amount is null or amount < 0 then
        raise exception using message = 'escrow', errcode = '22023';
      end if;
      if index > 1 and previous_date = change.value ->> 'effectiveDate' then
        raise exception using message = 'escrow_date', errcode = '22023';
      end if;
      previous_date := change.value ->> 'effectiveDate';
      change_dates := change_dates || previous_date;
      change_amounts := change_amounts || amount;
    end loop;
  end if;
  change_count := coalesce(array_length(change_dates, 1), 0);
  for period in 1 .. coalesce(array_length(p_due_dates, 1), 0) loop
    escrow := p_base;
    for i in 1 .. change_count loop
      if change_dates[i] collate "C" <= p_due_dates[period] collate "C" then
        escrow := change_amounts[i];
      end if;
    end loop;
    escrows[period] := escrow;
  end loop;
  return escrows;
end;
$$;

comment on function private.loan_schedule_escrows(jsonb, text[], bigint) is
  'FLOW-1435. withEscrowChanges (packages/shared/src/loan-schedule.ts): each due date''s escrow, the latest of p_terms.escrowChanges on or before it, else p_base. Refuses (22023) a bad or repeated date (escrow_date) and a bad amount (escrow).';

-- private.loan_schedule: as in 20261123050701_flow_1306_loan_schedule.sql, with each row's escrow from
-- private.loan_schedule_escrows (the balloon and the final adjustment, the last row's payment, move with its escrow).
create or replace function private.loan_schedule(p_terms jsonb)
returns jsonb
language plpgsql
immutable
set search_path = ''
set extra_float_digits = 1
as $$
declare
  built record;
  escrows bigint[];
  row_count integer;
  moved bigint;
begin
  built := private.loan_schedule_build(p_terms);
  escrows := private.loan_schedule_escrows(p_terms, built.due_dates, built.escrow_minor);
  row_count := coalesce(array_length(built.due_dates, 1), 0);
  moved := case when row_count > 0 then escrows[row_count] - built.escrow_minor else 0 end;
  return jsonb_build_object(
    'rows', coalesce((
      select jsonb_agg(jsonb_build_object(
        'period', u.period,
        'dueDate', u.due,
        'interestMinor', u.interest,
        'escrowMinor', u.escrow,
        'principalMinor', u.principal,
        'paymentMinor', u.interest + u.escrow + u.principal,
        'balanceMinor', u.balance
      ) order by u.period)
      from unnest(built.due_dates, built.interest_minor, built.principal_minor, built.balance_minor, escrows)
        with ordinality u(due, interest, principal, balance, escrow, period)
    ), '[]'::jsonb),
    'balloon', case when built.balloon_minor is not null then
      jsonb_build_object('amountMinor', built.balloon_minor + moved, 'ratioToPayment', to_jsonb(built.balloon_ratio))
    else 'null'::jsonb end,
    'finalAdjustment', case when built.final_adjustment_minor is not null then
      jsonb_build_object('amountMinor', built.final_adjustment_minor + moved)
    else 'null'::jsonb end
  );
end;
$$;

comment on function private.loan_schedule(jsonb) is
  'FLOW-1306. buildLoanSchedule (packages/shared/src/loan-schedule.ts) on LoanTerms as JSON, amounts in minor units: { rows, balloon, finalAdjustment }; FLOW-1435: escrowChanges set each row''s escrow. Refused terms raise 22023 with the LoanScheduleError code as the message. The shared vectors (packages/shared/fixtures/vectors/loan-schedule) run through both. One difference: an amount (principalMinor, paymentMinor, escrowMinor) above 2^53 - 1 is refused here (principal, payment, escrow), where the TypeScript bigint would build; no read sends one (agorotSchema refuses it too).';

revoke all on function private.loan_schedule_escrows(jsonb, text[], bigint) from public, anon, authenticated;
-- It reads no table: a read running as the user calls it, as the builder's other helpers.
grant execute on function private.loan_schedule_escrows(jsonb, text[], bigint) to authenticated, service_role;

-- private.loan_schedule_rebuild: as in 20261123050701_flow_1306_loan_schedule.sql, with the loan's escrow changes
-- (only when it has any, so every other loan's terms and terms_hash stay the same) and each row's escrow.
create or replace function private.loan_schedule_rebuild(p_loan_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  loan public.loans%rowtype;
  terms jsonb;
  built record;
  escrows bigint[];
  row_count integer;
  moved bigint := 0;
  balloon_minor bigint;
  balloon_ratio double precision;
  final_adjustment_minor bigint;
  failure text;
  state text := 'built';
begin
  -- The loan's row lock orders two writes to one loan: the second rebuild waits for the first to commit, then reads
  -- its rows and rates (no duplicate row, no stale meta). No key update does not conflict with the key share lock a
  -- loan_rates or loan_payment_changes write takes on its loan.
  select * into loan from public.loans where id = p_loan_id for no key update;
  if not found then
    return;
  end if;
  terms := jsonb_build_object(
    'principalMinor', loan.principal_minor,
    'annualRatePpm', loan.annual_rate_ppm,
    'termMonths', loan.term_months,
    'startDate', to_char(loan.start_date, 'YYYY-MM-DD'),
    'paymentMinor', loan.payment_minor,
    'escrowMinor', loan.escrow_minor,
    'kind', loan.kind::text,
    'interestOnlyMonths', loan.interest_only_months,
    'amortizationMonths', loan.amortization_months,
    'rates', coalesce((
      select jsonb_agg(jsonb_build_object(
        'effectiveDate', to_char(r.effective_date, 'YYYY-MM-DD'),
        'annualRatePpm', r.annual_rate_ppm
      ) order by r.effective_date)
      from public.loan_rates r
      where r.loan_id = loan.id
    ), '[]'::jsonb)
  );
  if exists (select 1 from public.loan_payment_changes c where c.loan_id = loan.id) then
    terms := terms || jsonb_build_object('escrowChanges', (
      select jsonb_agg(jsonb_build_object(
        'effectiveDate', to_char(c.effective_date, 'YYYY-MM-DD'),
        'escrowMinor', c.escrow_minor
      ) order by c.effective_date)
      from public.loan_payment_changes c
      where c.loan_id = loan.id
    ));
  end if;
  delete from public.loan_schedule_rows where loan_id = loan.id;
  if loan.status <> 'open'::public.loan_status
     or loan.kind = 'demand'::public.loan_kind
     or loan.term_months is null
     or loan.payment_minor is null
  then
    state := 'none';
  else
    begin
      built := private.loan_schedule_build(terms);
      escrows := private.loan_schedule_escrows(terms, built.due_dates, built.escrow_minor);
    exception when invalid_parameter_value then
      failure := sqlerrm;
      if failure not in ('principal', 'rate', 'term', 'payment', 'escrow', 'start_date', 'payment_below_interest',
                         'kind', 'interest_only_months', 'amortization_months', 'rate_date', 'escrow_date') then
        raise;
      end if;
      state := 'refused';
    end;
  end if;
  if state = 'built' then
    insert into public.loan_schedule_rows (
      company_id, loan_id, period, due_date, interest_minor, escrow_minor, principal_minor, payment_minor, balance_minor
    )
    select loan.company_id, loan.id, u.period, u.due::date, u.interest, u.escrow, u.principal,
      u.interest + u.escrow + u.principal, u.balance
    from unnest(built.due_dates, built.interest_minor, built.principal_minor, built.balance_minor, escrows)
      with ordinality u(due, interest, principal, balance, escrow, period);
    row_count := coalesce(array_length(built.due_dates, 1), 0);
    if row_count > 0 then
      moved := escrows[row_count] - built.escrow_minor;
    end if;
    balloon_minor := built.balloon_minor + moved;
    balloon_ratio := built.balloon_ratio;
    final_adjustment_minor := built.final_adjustment_minor + moved;
  end if;
  insert into public.loan_schedule_meta (
    company_id, loan_id, state, error, balloon_minor, balloon_ratio, final_adjustment_minor, terms_hash, built_at
  )
  values (
    loan.company_id, loan.id, state, failure,
    balloon_minor,
    balloon_ratio,
    final_adjustment_minor,
    md5(terms::text),
    now()
  )
  on conflict (loan_id) do update set
    company_id = excluded.company_id,
    state = excluded.state,
    error = excluded.error,
    balloon_minor = excluded.balloon_minor,
    balloon_ratio = excluded.balloon_ratio,
    final_adjustment_minor = excluded.final_adjustment_minor,
    terms_hash = excluded.terms_hash,
    built_at = excluded.built_at;
end;
$$;

revoke all on function private.loan_schedule_rebuild(uuid) from public, anon, authenticated;

-- A change's insert, update or delete rebuilds its loan: private.loan_rates_schedule_rebuild reads only loan_id of the
-- old and new rows, so it serves this table as it serves loan_rates.
create trigger loan_payment_changes_schedule
  after insert or update or delete on public.loan_payment_changes
  for each row execute function private.loan_rates_schedule_rebuild();

-- ---------------------------------------------------------------------------
-- 3. The forecasts and the outlooks: the escrow in force on the loan's next due date.
-- ---------------------------------------------------------------------------
-- The escrow of the loan's latest change on or before its first stored due date on or after p_today (p_today itself
-- when none is due), else p_escrow (the loan's own). Security invoker: the caller's RLS applies to both tables.
create function private.loan_escrow_ahead(p_loan_id uuid, p_escrow bigint, p_today date)
returns bigint
language sql
stable
set search_path = ''
as $$
  select coalesce((
    select c.escrow_minor
    from public.loan_payment_changes c
    where c.loan_id = p_loan_id
      and c.effective_date <= coalesce((
        select min(s.due_date)
        from public.loan_schedule_rows s
        where s.loan_id = p_loan_id and s.due_date >= p_today
      ), p_today)
    order by c.effective_date desc
    limit 1
  ), p_escrow);
$$;

comment on function private.loan_escrow_ahead(uuid, bigint, date) is
  'FLOW-1435. The escrow in force on the loan''s next due date on or after p_today (the latest loan_payment_changes row on or before it), else p_escrow. The forecasts and loan_outlooks build what is left of a schedule with one escrow: this one.';

revoke all on function private.loan_escrow_ahead(uuid, bigint, date) from public, anon, authenticated;
grant execute on function private.loan_escrow_ahead(uuid, bigint, date) to authenticated, service_role;

select pg_temp.patch('public.company_forecast(text[], text, date)',
  array[$a$      'paymentMinor', l.payment_minor,
      'escrowMinor', l.escrow_minor,$a$],
  array[$n$      -- FLOW-1435: the escrow in force on the next due date, and the payment with it.
      'paymentMinor', l.payment_minor - l.escrow_minor + private.loan_escrow_ahead(l.id, l.escrow_minor, today),
      'escrowMinor', private.loan_escrow_ahead(l.id, l.escrow_minor, today),$n$]);

select pg_temp.patch('public.project_forecast(uuid, text, date, text)',
  array[$a$      'paymentMinor', l.payment_minor,
      'escrowMinor', l.escrow_minor,$a$],
  array[$n$      -- FLOW-1435: the escrow in force on the next due date, and the payment with it.
      'paymentMinor', l.payment_minor - l.escrow_minor + private.loan_escrow_ahead(l.id, l.escrow_minor, today),
      'escrowMinor', private.loan_escrow_ahead(l.id, l.escrow_minor, today),$n$]);

select pg_temp.patch('public.loan_outlooks(date)',
  array[$a$          'paymentMinor', l.payment_minor,
          'escrowMinor', l.escrow_minor,$a$],
  array[$n$          -- FLOW-1435: the escrow in force on the next due date, and the payment with it.
          'paymentMinor', l.payment_minor - l.escrow_minor + private.loan_escrow_ahead(l.id, l.escrow_minor,
            coalesce(p_today, (now() at time zone 'Asia/Jerusalem')::date)),
          'escrowMinor', private.loan_escrow_ahead(l.id, l.escrow_minor,
            coalesce(p_today, (now() at time zone 'Asia/Jerusalem')::date)),$n$]);

-- ---------------------------------------------------------------------------
-- 4. MCP set_loan_payment.
-- ---------------------------------------------------------------------------
-- From p_effective_date on, the loan's escrow is p_escrow_minor (null removes the change on that date). The note is
-- kept with it. Undo kind loan_payment takes the write's id.
create function public.mcp_set_loan_payment(
  p_idempotency_key text,
  p_loan_id uuid,
  p_effective_date date,
  p_escrow_minor bigint,
  p_note text default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  gate jsonb;
  token uuid;
  hash text;
  prior jsonb;
  cid uuid;
  response jsonb;
  cur record;
  change_id uuid;
  write_id uuid;
  v_note text := nullif(btrim(p_note), '');
begin
  if p_idempotency_key is null
    or char_length(p_idempotency_key) < 1
    or char_length(p_idempotency_key) > 128
    or p_loan_id is null
    or p_effective_date is null
    or (p_escrow_minor is not null and (p_escrow_minor < 0 or p_escrow_minor > 9007199254740991))
    or char_length(v_note) > 200
    or (p_escrow_minor is null and v_note is not null)
  then
    return private.mcp_error('validation', 'validation');
  end if;

  gate := private.mcp_require_writer();
  if gate->>'ok' is distinct from 'true' then
    return gate;
  end if;
  token := (gate->>'token_id')::uuid;
  hash := 'loan_payment|' || p_loan_id::text || '|' || p_effective_date::text || '|'
    || coalesce(p_escrow_minor::text, 'null') || '|' || coalesce(v_note, '');
  prior := private.mcp_idempotency_lookup(token, p_idempotency_key, hash);
  if prior->>'state' = 'replay' then
    return prior->'response';
  end if;
  if prior->>'state' = 'conflict' then
    return private.mcp_error('conflict', 'conflict');
  end if;

  cid := private.current_company_id();
  response := private.mcp_error('refused', 'The write was refused.');
  begin
    -- The loan first, as every loan write does (0121).
    perform 1 from public.loans l where l.id = p_loan_id and l.company_id = cid for no key update;
    if not found then
      response := private.mcp_refused('loan not found');
    else
      select c.id, c.escrow_minor, c.note into cur
      from public.loan_payment_changes c
      where c.loan_id = p_loan_id and c.effective_date = p_effective_date
      for update;

      if not found and p_escrow_minor is null then
        response := private.mcp_refused('payment change not found');
      else
        if not found then
          insert into public.loan_payment_changes (company_id, loan_id, effective_date, escrow_minor, note)
          values (cid, p_loan_id, p_effective_date, p_escrow_minor, v_note)
          returning id into change_id;
        elsif p_escrow_minor is null then
          change_id := cur.id;
          delete from public.loan_payment_changes where id = cur.id;
        else
          change_id := cur.id;
          update public.loan_payment_changes set escrow_minor = p_escrow_minor, note = v_note
          where id = cur.id;
        end if;

        -- clock_timestamp, so two writes in one transaction still undo newest first.
        insert into private.mcp_writes (token_id, user_id, kind, loan_id, prior, created_at)
        values (
          token, auth.uid(), 'loan_payment', p_loan_id,
          jsonb_build_object(
            'change_id', change_id,
            'effective_date', p_effective_date,
            'before', case when cur.id is null then null
              else jsonb_build_object('escrow_minor', cur.escrow_minor, 'note', cur.note) end,
            'written', case when p_escrow_minor is null then null
              else jsonb_build_object('escrow_minor', p_escrow_minor, 'note', v_note) end
          ),
          clock_timestamp()
        )
        returning id into write_id;

        response := jsonb_build_object(
          'ok', true,
          'data', jsonb_build_object(
            'id', write_id,
            'change_id', change_id,
            'loan_id', p_loan_id,
            'effective_date', p_effective_date,
            'escrow_minor', p_escrow_minor,
            'note', v_note,
            'previous_escrow_minor', cur.escrow_minor,
            'undo_kind', 'loan_payment'
          )
        );
      end if;
    end if;
  exception
    when deadlock_detected or serialization_failure or lock_not_available then
      return private.mcp_error('unavailable', 'retry');
    when others then
      response := private.mcp_refused(sqlerrm);
  end;

  perform private.mcp_idempotency_store(token, p_idempotency_key, hash, response);
  return response;
end;
$$;

revoke all on function public.mcp_set_loan_payment(text, uuid, date, bigint, text) from public, anon, authenticated, service_role;
grant execute on function public.mcp_set_loan_payment(text, uuid, date, bigint, text) to authenticated;

comment on function public.mcp_set_loan_payment(text, uuid, date, bigint, text) is
  'FLOW-1435. MCP set_loan_payment: from p_effective_date on, the loan''s escrow is p_escrow_minor (null removes the change on that date). Undo kind loan_payment, by the write''s id.';

-- The undo of one write: the change on the write's date must still read as the write left it (gone when it removed
-- one), else conflict and nothing moves; then it goes back to what it was (gone when the write added it).
create function private.undo_loan_payment(p_company uuid, p_write private.mcp_writes)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  on_date date := (p_write.prior->>'effective_date')::date;
  before jsonb := p_write.prior->'before';
  cur jsonb;
begin
  perform 1 from public.loans l where l.id = p_write.loan_id and l.company_id = p_company for no key update;
  if not found then
    return private.mcp_error('not_found', 'not found');
  end if;

  select jsonb_build_object('escrow_minor', c.escrow_minor, 'note', c.note) into cur
  from public.loan_payment_changes c
  where c.loan_id = p_write.loan_id and c.effective_date = on_date
  for update;
  if cur is distinct from (case when jsonb_typeof(p_write.prior->'written') = 'object' then p_write.prior->'written' end) then
    return private.mcp_error('conflict', 'conflict');
  end if;

  if jsonb_typeof(before) is distinct from 'object' then
    delete from public.loan_payment_changes c where c.loan_id = p_write.loan_id and c.effective_date = on_date;
  elsif cur is null then
    insert into public.loan_payment_changes (id, company_id, loan_id, effective_date, escrow_minor, note)
    values ((p_write.prior->>'change_id')::uuid, p_company, p_write.loan_id, on_date,
      (before->>'escrow_minor')::bigint, before->>'note');
  else
    update public.loan_payment_changes c
    set escrow_minor = (before->>'escrow_minor')::bigint, note = before->>'note'
    where c.loan_id = p_write.loan_id and c.effective_date = on_date;
  end if;
  update private.mcp_writes set undone_at = clock_timestamp() where id = p_write.id and undone_at is null;
  return jsonb_build_object('ok', true, 'data', jsonb_build_object('kind', p_write.kind, 'id', p_write.id));
end;
$$;

revoke all on function private.undo_loan_payment(uuid, private.mcp_writes) from public, anon, authenticated, service_role;

create or replace function pg_temp.anchor_count(p_def text, p_anchor text)
returns integer
language sql
immutable
as $$
  select (length(p_def) - length(replace(p_def, p_anchor, ''))) / nullif(length(p_anchor), 0);
$$;

-- The undo log takes the kind loan_payment.
do $kinds$
declare
  def text;
begin
  def := (select pg_get_constraintdef(oid) from pg_constraint
          where conrelid = 'private.mcp_writes'::regclass and conname = 'mcp_writes_kind_check');
  if pg_temp.anchor_count(def, ']))') <> 1 then
    raise exception 'mcp_writes_kind_check is not the expected definition';
  end if;
  execute 'alter table private.mcp_writes drop constraint mcp_writes_kind_check';
  execute 'alter table private.mcp_writes add constraint mcp_writes_kind_check '
    || replace(def, ']))', $n$, 'loan_payment'::text]))$n$);

  def := (select pg_get_constraintdef(oid) from pg_constraint
          where conrelid = 'private.mcp_writes'::regclass and conname = 'mcp_writes_target');
  if right(def, 1) <> ')' then
    raise exception 'mcp_writes_target is not the expected definition';
  end if;
  execute 'alter table private.mcp_writes drop constraint mcp_writes_target';
  execute 'alter table private.mcp_writes add constraint mcp_writes_target '
    || left(def, length(def) - 1)
    || $n$ OR ((kind = 'loan_payment'::text) AND (loan_id IS NOT NULL) AND (prior ? 'change_id'::text) AND (prior ? 'effective_date'::text)))$n$;
end
$kinds$;

-- mcp_undo takes loan_payment, found by the write's id.
do $undo$
declare
  def text;
  a_kinds constant text := $a$p_kind not in ($a$;
  a_lookup constant text := $a$(p_kind = 'supplier_category' and w.kind = 'supplier_category' and w.transaction_id = p_id)$a$;
  a_branch constant text := $a$    elsif p_kind = 'supplier_category' then$a$;
begin
  def := pg_get_functiondef('public.mcp_undo(text,text,uuid)'::regprocedure);
  if pg_temp.anchor_count(def, a_kinds) <> 1 or pg_temp.anchor_count(def, a_lookup) <> 1
    or pg_temp.anchor_count(def, a_branch) <> 1 then
    raise exception 'mcp_undo is not the expected definition';
  end if;
  def := replace(def, a_kinds, $n$p_kind not in ('loan_payment', $n$);
  def := replace(def, a_lookup, a_lookup || $n$
        or (p_kind = 'loan_payment' and w.kind = 'loan_payment' and w.id = p_id)$n$);
  def := replace(def, a_branch, $n$    elsif p_kind = 'loan_payment' then
      -- FLOW-1435: the escrow change goes back to what it was while it reads as the write left it.
      response := private.undo_loan_payment(cid, rec);
$n$ || a_branch);
  execute def;
end
$undo$;

drop function pg_temp.anchor_count(text, text);

-- mcp_refused names the new refusals.
select pg_temp.patch('private.mcp_refused(text)',
  array[$a$        'placed_in_service is before 1950',
$a$],
  array[$n$        'placed_in_service is before 1950',
        'payment change before the loan start',
        'payment change not found',
        'a demand loan has no escrow',
$n$]);

-- mcp_list_loans lists each loan's escrow changes, oldest first.
select pg_temp.patch('public.mcp_list_loans()',
  array[$a$    'rates', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', r.id,$a$],
  array[$n$    'escrow_changes', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', c.id,
        'effective_date', c.effective_date,
        'escrow_minor', c.escrow_minor,
        'note', c.note
      ) order by c.effective_date)
      from public.loan_payment_changes c
      where c.company_id = l.company_id
        and c.loan_id = l.id
    ), '[]'::jsonb),
    'rates', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', r.id,$n$]);

-- Jev's loan candidates carry the escrow changes, so the payment it matches a line by, and the split it writes, are
-- the ones due on the line's date (supabase/functions/_shared/jev_tag_loan.ts).
select pg_temp.patch('public.jev_loan_candidates(uuid)',
  array[$a$      -- The newest payment attached to this loan: its line's amount, for a recurring payment.$a$],
  array[$n$      'escrow_changes', coalesce((
        select jsonb_agg(jsonb_build_object('effective_date', c.effective_date, 'escrow_minor', c.escrow_minor)
          order by c.effective_date)
        from public.loan_payment_changes c
        where c.company_id = l.company_id and c.loan_id = l.id
      ), '[]'::jsonb),
      -- The newest payment attached to this loan: its line's amount, for a recurring payment.$n$]);

-- The project page's loans carry them too, so its next payment is the one due (app/src/screens/project-investment-data.ts).
select pg_temp.patch('public.get_project(uuid, text, date, date, boolean)',
  array[$a$          where r.company_id = l.company_id
            and r.loan_id = l.id
        ), '[]'::jsonb)
      ) order by l.name, l.id)$a$],
  array[$n$          where r.company_id = l.company_id
            and r.loan_id = l.id
        ), '[]'::jsonb),
        -- FLOW-1435: the escrow from a date on.
        'escrow_changes', coalesce((
          select jsonb_agg(jsonb_build_object(
            'effective_date', c.effective_date,
            'escrow_minor', c.escrow_minor
          ) order by c.effective_date)
          from public.loan_payment_changes c
          where c.company_id = l.company_id
            and c.loan_id = l.id
        ), '[]'::jsonb)
      ) order by l.name, l.id)$n$]);

-- ---------------------------------------------------------------------------
-- 5. The app's writes.
-- ---------------------------------------------------------------------------
-- Adds a change to a loan of the caller's company (one per day: a second on the same day replaces the first), or
-- changes one by its id. Returns the change's id. A viewer, or another company's loan or change, is 42501 forbidden.
create function public.save_loan_payment_change(
  p_loan_id uuid,
  p_effective_date date,
  p_escrow_minor bigint,
  p_note text default null,
  p_change_id uuid default null
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  cid uuid := private.current_company_id();
  rid uuid;
  v_note text := nullif(btrim(p_note), '');
begin
  if cid is null then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  perform 1 from public.loans l where l.id = p_loan_id and l.company_id = cid;
  if not found then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if p_change_id is not null then
    update public.loan_payment_changes c
    set effective_date = p_effective_date, escrow_minor = p_escrow_minor, note = v_note
    where c.id = p_change_id and c.loan_id = p_loan_id and c.company_id = cid
    returning c.id into rid;
    if rid is null then
      raise exception 'forbidden' using errcode = '42501';
    end if;
    return rid;
  end if;
  insert into public.loan_payment_changes (company_id, loan_id, effective_date, escrow_minor, note)
  values (cid, p_loan_id, p_effective_date, p_escrow_minor, v_note)
  on conflict (loan_id, effective_date) do update
    set escrow_minor = excluded.escrow_minor, note = excluded.note
  returning id into rid;
  return rid;
end;
$$;

revoke all on function public.save_loan_payment_change(uuid, date, bigint, text, uuid) from public, anon, authenticated, service_role;
grant execute on function public.save_loan_payment_change(uuid, date, bigint, text, uuid) to authenticated;
comment on function public.save_loan_payment_change(uuid, date, bigint, text, uuid) is
  'FLOW-1435: the app adds an escrow change to a loan of the caller''s company (one per day), or changes one by its id. Returns its id.';

create function public.delete_loan_payment_change(p_change_id uuid)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  cid uuid := private.current_company_id();
  rid uuid;
begin
  if cid is null then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  delete from public.loan_payment_changes c
  where c.id = p_change_id and c.company_id = cid
  returning c.id into rid;
  if rid is null then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  return rid;
end;
$$;

revoke all on function public.delete_loan_payment_change(uuid) from public, anon, authenticated, service_role;
grant execute on function public.delete_loan_payment_change(uuid) to authenticated;
comment on function public.delete_loan_payment_change(uuid) is
  'FLOW-1435: the app removes an escrow change of a loan of the caller''s company. Returns its id.';

drop function pg_temp.patch(text, text[], text[]);

commit;
