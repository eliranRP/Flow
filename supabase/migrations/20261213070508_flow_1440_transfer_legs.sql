-- FLOW-1440: own-account transfers count on a bank reconciliation (decision 0284).
--
-- The sync skips a transfer between two of the company's synced accounts (decisions 0086, 0203): it is
-- not income or spend, and the ledger never holds it. The bank statement still shows it, so an
-- account that pays a synced card's autopay or moves money to another synced account could never
-- reconcile. The sync now sends each skipped transfer's posted leg with its skip, and this keeps it in
-- public.bank_transfer_legs, outside the ledger: profit and loss, cash, review, search and Home never
-- read it. Only the reconciliation does.
--
-- 1. public.bank_transfer_legs and public.bank_reconciliation_transfers (a leg cleared on a statement).
-- 2. private.save_transfer_legs, called by upsert_connector_lines with the skips. A leg comes back with
--    its skip on each run; a void marks it removed, and so does the same id imported as a ledger line
--    (its other account is no longer synced).
-- 3. The reconciliation: the candidates, the clear, the cleared total, changed_since, the snapshot and
--    its apply, the undo's conflict check and unreconciled_before_last count the legs beside the lines.
-- 4. Every Mercury connection rereads its history once (sync_cursor null, as a change of accounts
--    does), so the transfers before this change are recorded.

begin;

create or replace function pg_temp.anchor_count(p_def text, p_anchor text)
returns integer
language sql
immutable
as $$ select (length(p_def) - length(replace(p_def, p_anchor, ''))) / length(p_anchor); $$;

-- ---------------------------------------------------------------------------
-- 1. Tables.
-- ---------------------------------------------------------------------------
create table public.bank_transfer_legs (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies (id) on delete cascade,
  provider public.connector_provider not null,
  external_id text not null check (char_length(external_id) between 1 and 128),
  bank_account_id text not null check (char_length(bank_account_id) between 1 and 200),
  currency text not null check (currency ~ '^[A-Z]{3}$'),
  amount_minor bigint not null check (amount_minor <> 0),
  cash_date date not null,
  reason text not null check (char_length(reason) between 1 and 64),
  removed_at timestamptz,
  updated_at timestamptz not null default now(),
  constraint bank_transfer_legs_external unique (company_id, provider, external_id),
  constraint bank_transfer_legs_company_id unique (company_id, id)
);

create index bank_transfer_legs_account_idx on public.bank_transfer_legs (company_id, bank_account_id, cash_date);

comment on table public.bank_transfer_legs is
  'FLOW-1440: a posted leg of a transfer between two synced accounts, which the ledger skips. Signed: money out is negative. Read only by the bank reconciliation.';

create table public.bank_reconciliation_transfers (
  company_id uuid not null references public.companies (id) on delete cascade,
  reconciliation_id uuid not null,
  leg_id uuid not null,
  amount_minor bigint not null,
  cash_date date not null,
  primary key (reconciliation_id, leg_id),
  -- A leg clears on one statement only.
  constraint bank_reconciliation_transfers_once unique (company_id, leg_id),
  constraint bank_reconciliation_transfers_rec_fkey foreign key (company_id, reconciliation_id)
    references public.bank_reconciliations (company_id, id) on delete cascade,
  constraint bank_reconciliation_transfers_leg_fkey foreign key (company_id, leg_id)
    references public.bank_transfer_legs (company_id, id) on delete cascade
);

create index bank_reconciliation_transfers_rec_idx on public.bank_reconciliation_transfers (company_id, reconciliation_id);

comment on table public.bank_reconciliation_transfers is
  'FLOW-1440: a transfer leg cleared on a statement, with its amount and cash date as cleared.';

alter table public.bank_transfer_legs enable row level security;
alter table public.bank_reconciliation_transfers enable row level security;
create policy bank_transfer_legs_select on public.bank_transfer_legs
  for select to authenticated using (company_id = (select private.readable_company_id()));
create policy bank_reconciliation_transfers_select on public.bank_reconciliation_transfers
  for select to authenticated using (company_id = (select private.readable_company_id()));
revoke all on public.bank_transfer_legs, public.bank_reconciliation_transfers from public, anon, authenticated;
grant select on public.bank_transfer_legs, public.bank_reconciliation_transfers to authenticated;

create trigger bank_reconciliation_transfers_audit
  after insert or update or delete on public.bank_reconciliation_transfers
  for each row execute function private.audit_row('leg_id');

-- ---------------------------------------------------------------------------
-- 2. The sync keeps the legs.
-- ---------------------------------------------------------------------------
create function private.save_transfer_legs(p_company uuid, p_provider public.connector_provider, p_lines jsonb)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if jsonb_typeof(p_lines -> 'skips') = 'array' then
    with incoming as (
      select distinct on (item ->> 'external_id')
        item ->> 'external_id' as external_id,
        left(item ->> 'reason', 64) as reason,
        item -> 'leg' as leg
      from jsonb_array_elements(p_lines -> 'skips') as item
      where jsonb_typeof(item) = 'object'
        and jsonb_typeof(item -> 'leg') = 'object'
        and char_length(item ->> 'external_id') between 1 and 128
        and coalesce(item ->> 'reason', '') <> ''
        and char_length(item -> 'leg' ->> 'account_id') between 1 and 200
        and (item -> 'leg' ->> 'currency') ~ '^[A-Z]{3}$'
        and jsonb_typeof(item -> 'leg' -> 'amount_minor') = 'number'
        and (item -> 'leg' ->> 'amount_minor') ~ '^-?[1-9][0-9]{0,14}$'
        and (item -> 'leg' ->> 'cash_date') ~ '^\d{4}-\d{2}-\d{2}$'
      order by item ->> 'external_id'
    )
    insert into public.bank_transfer_legs as l
      (company_id, provider, external_id, bank_account_id, currency, amount_minor, cash_date, reason)
    select p_company, p_provider, x.external_id, x.leg ->> 'account_id', x.leg ->> 'currency',
      (x.leg ->> 'amount_minor')::bigint, (x.leg ->> 'cash_date')::date, x.reason
    from incoming x
    on conflict (company_id, provider, external_id) do update set
      bank_account_id = excluded.bank_account_id,
      currency = excluded.currency,
      amount_minor = excluded.amount_minor,
      cash_date = excluded.cash_date,
      reason = excluded.reason,
      removed_at = null,
      updated_at = now()
    where (l.bank_account_id, l.currency, l.amount_minor, l.cash_date, l.reason)
        is distinct from (excluded.bank_account_id, excluded.currency, excluded.amount_minor, excluded.cash_date, excluded.reason)
      or l.removed_at is not null;

    -- Mercury voided the transfer.
    update public.bank_transfer_legs l set removed_at = now(), updated_at = now()
    where l.company_id = p_company and l.provider = p_provider and l.removed_at is null
      and l.external_id in (
        select item ->> 'external_id' from jsonb_array_elements(p_lines -> 'skips') as item
        where jsonb_typeof(item) = 'object' and item ->> 'reason' = 'void_status');
  end if;

  -- The same id is a ledger line now (its other account is no longer synced): the line counts, not the leg.
  if jsonb_typeof(p_lines -> 'lines') = 'array' then
    update public.bank_transfer_legs l set removed_at = now(), updated_at = now()
    where l.company_id = p_company and l.provider = p_provider and l.removed_at is null
      and l.external_id in (
        select item ->> 'external_id' from jsonb_array_elements(p_lines -> 'lines') as item
        where jsonb_typeof(item) = 'object');
  end if;
end;
$$;

revoke all on function private.save_transfer_legs(uuid, public.connector_provider, jsonb)
  from public, anon, authenticated, service_role;

do $upsert$
declare
  def text;
  anchor constant text := $a$  -- FLOW-509: skip records and recheck stamps commit with the lines.$a$;
begin
  def := pg_get_functiondef('public.upsert_connector_lines(uuid,public.connector_provider,jsonb,text,text,smallint)'::regprocedure);
  if pg_temp.anchor_count(def, anchor) <> 1 then
    raise exception 'upsert_connector_lines is not the expected definition';
  end if;
  execute replace(def, anchor, $n$  -- FLOW-1440: a skipped transfer's posted leg, for the bank reconciliation.
  perform private.save_transfer_legs(p_company, p_provider, p_lines);

$n$ || anchor);
end
$upsert$;

-- ---------------------------------------------------------------------------
-- 3. The reconciliation counts the legs.
-- ---------------------------------------------------------------------------
-- The candidates gain a transfer flag: the legs of the account beside its ledger lines.
drop function private.reconcile_candidates(uuid, uuid);
create function private.reconcile_candidates(p_company uuid, p_rec uuid)
returns table (transaction_id uuid, cash_date date, amount_minor bigint, description text, cleared boolean, transfer boolean)
language sql
stable
security definer
set search_path = ''
as $$
  select t.id, coalesce(t.cash_date, t.doc_date), t.amount_gross, t.description,
    exists (select 1 from public.bank_reconciliation_lines l where l.reconciliation_id = r.id and l.transaction_id = t.id),
    false
  from public.bank_reconciliations r
  join public.transactions t
    on t.company_id = r.company_id and t.provider_meta ->> 'account_id' = r.bank_account_id
   and t.removed_at is null and t.line_status = 'posted' and t.currency = r.currency
   and coalesce(t.cash_date, t.doc_date) <= r.statement_date
  where r.company_id = p_company and r.id = p_rec
    and not exists (
      select 1 from public.bank_reconciliation_lines l
      where l.company_id = t.company_id and l.transaction_id = t.id and l.reconciliation_id <> r.id)
  union all
  select g.id, g.cash_date, g.amount_minor, 'Transfer between the company''s own accounts (not in the books)',
    exists (select 1 from public.bank_reconciliation_transfers l where l.reconciliation_id = r.id and l.leg_id = g.id),
    true
  from public.bank_reconciliations r
  join public.bank_transfer_legs g
    on g.company_id = r.company_id and g.bank_account_id = r.bank_account_id
   and g.removed_at is null and g.currency = r.currency and g.cash_date <= r.statement_date
  where r.company_id = p_company and r.id = p_rec
    and not exists (
      select 1 from public.bank_reconciliation_transfers l
      where l.company_id = g.company_id and l.leg_id = g.id and l.reconciliation_id <> r.id);
$$;

revoke all on function private.reconcile_candidates(uuid, uuid) from public, anon, authenticated, service_role;

-- Clears candidates: all of them (p_ids null) or those named. A leg goes to the transfers table.
create function private.reconcile_clear(p_company uuid, p_rec uuid, p_ids uuid[])
returns void
language sql
security definer
set search_path = ''
as $$
  insert into public.bank_reconciliation_lines (company_id, reconciliation_id, transaction_id, amount_minor, cash_date)
  select p_company, p_rec, q.transaction_id, q.amount_minor, q.cash_date
  from private.reconcile_candidates(p_company, p_rec) q
  where not q.transfer and not q.cleared and (p_ids is null or q.transaction_id = any (p_ids));
  insert into public.bank_reconciliation_transfers (company_id, reconciliation_id, leg_id, amount_minor, cash_date)
  select p_company, p_rec, q.transaction_id, q.amount_minor, q.cash_date
  from private.reconcile_candidates(p_company, p_rec) q
  where q.transfer and not q.cleared and (p_ids is null or q.transaction_id = any (p_ids));
$$;

revoke all on function private.reconcile_clear(uuid, uuid, uuid[]) from public, anon, authenticated, service_role;

do $start$
declare
  def text;
  anchor constant text := $a$      insert into public.bank_reconciliation_lines (company_id, reconciliation_id, transaction_id, amount_minor, cash_date)
      select head.o_company, rid, q.transaction_id, q.amount_minor, q.cash_date
      from private.reconcile_candidates(head.o_company, rid) q;$a$;
begin
  def := pg_get_functiondef('public.mcp_start_reconciliation(text,text,date,bigint,bigint,boolean)'::regprocedure);
  if pg_temp.anchor_count(def, anchor) <> 1 then
    raise exception 'mcp_start_reconciliation is not the expected definition';
  end if;
  execute replace(def, anchor, $n$      perform private.reconcile_clear(head.o_company, rid, null);$n$);
end
$start$;

do $clear$
declare
  def text;
  ins constant text := $a$      insert into public.bank_reconciliation_lines (company_id, reconciliation_id, transaction_id, amount_minor, cash_date)
      select head.o_company, p_reconciliation_id, q.transaction_id, q.amount_minor, q.cash_date
      from private.reconcile_candidates(head.o_company, p_reconciliation_id) q
      where q.transaction_id = any(p_transaction_ids) and not q.cleared;$a$;
  del constant text := $a$        and l.transaction_id = any(p_transaction_ids);$a$;
begin
  def := pg_get_functiondef('public.mcp_clear_reconciliation_lines(text,uuid,uuid[],boolean)'::regprocedure);
  if pg_temp.anchor_count(def, ins) <> 1 or pg_temp.anchor_count(def, del) <> 1 then
    raise exception 'mcp_clear_reconciliation_lines is not the expected definition';
  end if;
  def := replace(def, ins, $n$      perform private.reconcile_clear(head.o_company, p_reconciliation_id, p_transaction_ids);$n$);
  def := replace(def, del, del || $n$
      delete from public.bank_reconciliation_transfers l
      where l.company_id = head.o_company and l.reconciliation_id = p_reconciliation_id
        and l.leg_id = any(p_transaction_ids);$n$);
  execute def;
end
$clear$;

create or replace function private.reconcile_json(p_company uuid, p_rec uuid, p_lines boolean)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  with r as (
    select x.* from public.bank_reconciliations x where x.company_id = p_company and x.id = p_rec
  ), c as (
    select coalesce(sum(k.amount_minor), 0)::bigint as cleared, count(*) as n
    from (
      select l.amount_minor from public.bank_reconciliation_lines l
      where l.company_id = p_company and l.reconciliation_id = p_rec
      union all
      select l.amount_minor from public.bank_reconciliation_transfers l
      where l.company_id = p_company and l.reconciliation_id = p_rec
    ) k
  )
  select jsonb_build_object(
    'reconciliation_id', r.id,
    'bank_account_id', r.bank_account_id,
    'currency', r.currency,
    'statement_date', r.statement_date,
    'status', r.status,
    'opening_balance_minor', r.opening_balance_minor,
    'cleared_minor', c.cleared,
    'cleared_count', c.n,
    'ending_balance_minor', r.ending_balance_minor,
    'difference_minor', r.opening_balance_minor + c.cleared - r.ending_balance_minor,
    'finished_at', r.finished_at,
    'finished_by_name', case when r.finished_by is null then null else private.user_display_name(r.finished_by) end,
    'changed_since', coalesce((
      select jsonb_agg(k.item order by k.d)
      from (
        select l.cash_date as d, jsonb_build_object('transaction_id', l.transaction_id,
            'cleared_amount_minor', l.amount_minor, 'cleared_cash_date', l.cash_date,
            'amount_minor', t.amount_gross, 'cash_date', coalesce(t.cash_date, t.doc_date),
            'removed', t.removed_at is not null or t.line_status <> 'posted') as item
        from public.bank_reconciliation_lines l
        join public.transactions t on t.id = l.transaction_id and t.company_id = l.company_id
        where l.company_id = p_company and l.reconciliation_id = p_rec
          and (t.amount_gross <> l.amount_minor or coalesce(t.cash_date, t.doc_date) <> l.cash_date
            or t.removed_at is not null or t.line_status <> 'posted')
        union all
        select l.cash_date, jsonb_build_object('transaction_id', l.leg_id, 'transfer', true,
            'cleared_amount_minor', l.amount_minor, 'cleared_cash_date', l.cash_date,
            'amount_minor', g.amount_minor, 'cash_date', g.cash_date,
            'removed', g.removed_at is not null)
        from public.bank_reconciliation_transfers l
        join public.bank_transfer_legs g on g.id = l.leg_id and g.company_id = l.company_id
        where l.company_id = p_company and l.reconciliation_id = p_rec
          and (g.amount_minor <> l.amount_minor or g.cash_date <> l.cash_date or g.removed_at is not null)
      ) k), '[]'::jsonb),
    'created_at', r.created_at
  ) || case when p_lines then (
    -- FLOW-870: the first 2001 by date tell both the 2000 lines and whether more follow.
    with q as (
      select k.* from private.reconcile_candidates(p_company, p_rec) k
      order by k.cash_date, k.transaction_id
      limit 2001
    ), n as (
      select q.*, row_number() over (order by q.cash_date, q.transaction_id) as i from q
    )
    select jsonb_build_object(
      'lines', coalesce((
        select jsonb_agg(jsonb_build_object('transaction_id', n.transaction_id, 'cash_date', n.cash_date,
            'amount_minor', n.amount_minor, 'description', n.description, 'cleared', n.cleared)
            || case when n.transfer then jsonb_build_object('transfer', true) else '{}'::jsonb end
          order by n.i)
        from n where n.i <= 2000), '[]'::jsonb),
      'lines_truncated', exists (select 1 from n where n.i > 2000))
  ) else '{}'::jsonb end
  from r, c;
$$;

-- The legs join the snapshot only when there are some, so a write stored before this change still
-- matches its own after-image on undo.
create or replace function private.reconcile_snapshot(p_company uuid, p_rec uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'reconciliation', (select to_jsonb(x) from public.bank_reconciliations x where x.company_id = p_company and x.id = p_rec),
    'lines', coalesce((
      select jsonb_agg(jsonb_build_object('transaction_id', l.transaction_id, 'amount_minor', l.amount_minor,
          'cash_date', l.cash_date) order by l.transaction_id)
      from public.bank_reconciliation_lines l where l.company_id = p_company and l.reconciliation_id = p_rec), '[]'::jsonb))
  || coalesce((
    select jsonb_build_object('transfers', jsonb_agg(jsonb_build_object('leg_id', l.leg_id,
        'amount_minor', l.amount_minor, 'cash_date', l.cash_date) order by l.leg_id))
    from public.bank_reconciliation_transfers l where l.company_id = p_company and l.reconciliation_id = p_rec
    having count(*) > 0), '{}'::jsonb);
$$;

create or replace function private.reconcile_apply(p_company uuid, p_rec uuid, p_target jsonb)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  delete from public.bank_reconciliation_lines l where l.company_id = p_company and l.reconciliation_id = p_rec;
  delete from public.bank_reconciliation_transfers l where l.company_id = p_company and l.reconciliation_id = p_rec;
  if p_target -> 'reconciliation' is null or p_target -> 'reconciliation' = 'null'::jsonb then
    delete from public.bank_reconciliations x where x.company_id = p_company and x.id = p_rec;
    return;
  end if;
  insert into public.bank_reconciliations
  select (jsonb_populate_record(null::public.bank_reconciliations, p_target -> 'reconciliation')).*
  on conflict (id) do update set
    statement_date = excluded.statement_date,
    opening_balance_minor = excluded.opening_balance_minor,
    ending_balance_minor = excluded.ending_balance_minor,
    status = excluded.status,
    finished_at = excluded.finished_at,
    finished_by = excluded.finished_by;
  insert into public.bank_reconciliation_lines (company_id, reconciliation_id, transaction_id, amount_minor, cash_date)
  select p_company, p_rec, (l ->> 'transaction_id')::uuid, (l ->> 'amount_minor')::bigint, (l ->> 'cash_date')::date
  from jsonb_array_elements(p_target -> 'lines') l;
  insert into public.bank_reconciliation_transfers (company_id, reconciliation_id, leg_id, amount_minor, cash_date)
  select p_company, p_rec, (l ->> 'leg_id')::uuid, (l ->> 'amount_minor')::bigint, (l ->> 'cash_date')::date
  from jsonb_array_elements(coalesce(p_target -> 'transfers', '[]'::jsonb)) l;
end;
$$;

-- The undo: a leg cleared since on another statement is a conflict too.
do $undo$
declare
  def text;
  anchor constant text := $a$  perform set_config('flow.audit_reason', 'undo ' || p_write.kind, true);$a$;
begin
  def := pg_get_functiondef('private.undo_reconcile_write(uuid,private.mcp_writes)'::regprocedure);
  if pg_temp.anchor_count(def, anchor) <> 1 then
    raise exception 'undo_reconcile_write is not the expected definition';
  end if;
  execute replace(def, anchor, $n$  -- FLOW-1440: the same for a transfer leg.
  if exists (
    select 1 from jsonb_array_elements(coalesce(p_write.prior -> 'before' -> 'transfers', '[]'::jsonb)) l
    join public.bank_reconciliation_transfers o
      on o.company_id = p_company and o.leg_id = (l ->> 'leg_id')::uuid
    where o.reconciliation_id <> rid)
  then
    return private.mcp_error('conflict', 'conflict');
  end if;
$n$ || anchor);
end
$undo$;

-- A late leg before the last finished statement is reported like a late line.
do $list$
declare
  def text;
  anchor constant text := $a$          and not exists (select 1 from public.bank_reconciliation_lines l where l.company_id = cid and l.transaction_id = t.id)
        group by x.bank_account_id$a$;
  src constant text := $a$        select x.bank_account_id, count(*) as n, sum(t.amount_gross)::bigint as m
        from public.bank_reconciliations x
        join public.transactions t on t.company_id = x.company_id and t.provider_meta ->> 'account_id' = x.bank_account_id
          and t.removed_at is null and t.line_status = 'posted' and coalesce(t.cash_date, t.doc_date) <= x.statement_date$a$;
begin
  def := pg_get_functiondef('public.mcp_list_reconciliations(text)'::regprocedure);
  if pg_temp.anchor_count(def, anchor) <> 1 or pg_temp.anchor_count(def, src) <> 1 then
    raise exception 'mcp_list_reconciliations is not the expected definition';
  end if;
  def := replace(def, src, $n$        select x.bank_account_id, count(*) as n, sum(t.amount_minor)::bigint as m
        from public.bank_reconciliations x
        join (
          select t.company_id, t.id, t.provider_meta ->> 'account_id' as account_id,
            coalesce(t.cash_date, t.doc_date) as d, t.amount_gross as amount_minor, false as transfer
          from public.transactions t
          where t.company_id = cid and t.removed_at is null and t.line_status = 'posted'
          union all
          select g.company_id, g.id, g.bank_account_id, g.cash_date, g.amount_minor, true
          from public.bank_transfer_legs g
          where g.company_id = cid and g.removed_at is null
        ) t on t.company_id = x.company_id and t.account_id = x.bank_account_id and t.d <= x.statement_date$n$);
  def := replace(def, anchor, $n$          and not exists (select 1 from public.bank_reconciliation_lines l where l.company_id = cid and l.transaction_id = t.id)
          and not exists (select 1 from public.bank_reconciliation_transfers l where l.company_id = cid and l.leg_id = t.id)
        group by x.bank_account_id$n$);
  execute def;
end
$list$;

-- ---------------------------------------------------------------------------
-- 4. Every Mercury connection rereads its history once, so earlier transfers are recorded.
-- ---------------------------------------------------------------------------
update public.connector_connections set sync_cursor = null
where provider = 'mercury' and sync_cursor is not null;

commit;
