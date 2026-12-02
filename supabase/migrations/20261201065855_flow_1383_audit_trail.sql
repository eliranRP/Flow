-- FLOW-1383. The audit trail, made complete and tamper-evident. Decision 0272.
--
-- Before this migration public.audit_log recorded who did what to which row and when, for 14 tables,
-- only for a signed-in user, with no values, and it was deleted with its company. This migration:
--
--  1. Records values. An insert logs the new row, a delete the old row, an update only the columns that
--     changed, old and new (updated_at alone is not a change, and an update that changes nothing logs
--     nothing). Encrypted keys, nonces and idempotency keys are never logged.
--  2. Covers every bookkeeping table: the ledger (accounts, the parts a person writes on legs, journal
--     entries and their counter legs), loans and their schedules, prepaid schedules, files and notes,
--     invoice links and marks, transfer and recurring matches, the connections and the viewers. The
--     derived legs (bank, VAT, a whole-line item) are rebuilt from the line on every posting and are not
--     logged; the line itself is.
--  3. Logs every writer: actor_kind is user (the app), mcp (a flow-mcp token: source mcp:<credential>) or
--     system (no signed-in user: a sync with the service role, a pg_cron job, a migration), with source
--     naming the role or job. Until now a write with no user was skipped.
--  4. Keeps the log when its company or user goes: the foreign keys go, the ids stay. A company's delete
--     logs the company row once; the rows the delete cascades to are not logged one by one.
--  5. Is append-only: a trigger refuses any update, delete or truncate, for every role, except the
--     sealer setting the hash columns of a row once and the 7-year purge. The clients and the service
--     role lose update, delete and truncate on the table as well.
--  6. Is a hash chain per company: private.audit_seal (pg_cron, every 5 minutes, and once here for the
--     rows already there) gives each row chain_seq, prev_hash and row_hash = sha256(prev_hash || the
--     row). private.audit_verify recomputes it. The chain order is the order rows were sealed in.
--  7. Flags a write that touches a line dated on or before the books-closed date (meta.closed_period),
--     and records the reason of a write that gives one (meta.reason, from flow.audit_reason).
--  8. A move of the books-closed date back (a reopen) needs a reason: mcp_set_books_closed_through gains
--     p_reason, kept in the log.
--  9. A posted journal entry can be reversed: mcp_reverse_journal_entry posts the same legs with the
--     opposite sign on an open date, and journal_entries.reverses_id links the two.
-- 10. Removed notes and files are kept 7 years instead of 7 days, so a source document survives.
-- 11. MCP reads: mcp_audit_log, mcp_record_history, mcp_verify_audit_trail, mcp_changes_after_close.
--     Any member reads, as audit_log's select policy already allows.
--
-- The rows logged before this migration keep what they had (no values, actor_kind user); they are
-- sealed into the chain like every other row.

begin;

create or replace function pg_temp.anchor_count(p_def text, p_anchor text)
returns integer
language sql
immutable
as $$ select (length(p_def) - length(replace(p_def, p_anchor, ''))) / length(p_anchor); $$;

-- ---------------------------------------------------------------------------
-- 1. The table.
-- ---------------------------------------------------------------------------
alter table public.audit_log
  drop constraint audit_log_company_id_fkey,
  drop constraint audit_log_actor_id_fkey,
  alter column actor_id drop not null,
  add column actor_kind text not null default 'user'
    constraint audit_log_actor_kind check (actor_kind in ('user', 'mcp', 'system')),
  add column source text,
  add column old_values jsonb,
  add column new_values jsonb,
  add column chain_seq bigint,
  add column prev_hash bytea,
  add column row_hash bytea,
  add column sealed_at timestamptz;

create unique index audit_log_chain_idx on public.audit_log (company_id, chain_seq) where chain_seq is not null;
create index audit_log_unsealed_idx on public.audit_log (company_id, id) where row_hash is null;
create index audit_log_entity_idx on public.audit_log (company_id, entity_id, created_at) where entity_id is not null;
-- A line's history also holds the rows that point at it (its parts, files, notes, links).
create index audit_log_line_idx on public.audit_log (company_id, ((coalesce(new_values, old_values) ->> 'transaction_id')))
  where coalesce(new_values, old_values) ? 'transaction_id';

comment on table public.audit_log is
  'Who changed what, when, and from which value to which (FLOW-1383, decision 0272). Append-only: a trigger refuses update, delete and truncate except the sealer and the 7-year purge. Each company''s rows form a sha256 hash chain (chain_seq, prev_hash, row_hash).';
comment on column public.audit_log.actor_kind is
  'user: the app; mcp: a flow-mcp token (source mcp:<credential id>); system: no signed-in user (a sync, a cron job, a migration).';
comment on column public.audit_log.old_values is
  'An update: the changed columns before. A delete: the whole row. Null on an insert. Secrets are never stored.';
comment on column public.audit_log.new_values is
  'An update: the changed columns after. An insert: the whole row. Null on a delete. Secrets are never stored.';

revoke update, delete, truncate on public.audit_log from anon, authenticated, service_role;

-- ---------------------------------------------------------------------------
-- 2. Append-only.
-- ---------------------------------------------------------------------------
create function private.audit_log_guard()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  seal_cols constant text[] := array['chain_seq', 'prev_hash', 'row_hash', 'sealed_at'];
begin
  if tg_op = 'INSERT' then
    -- Only the sealer sets the chain.
    new.chain_seq := null;
    new.prev_hash := null;
    new.row_hash := null;
    new.sealed_at := null;
    return new;
  end if;
  if tg_op = 'UPDATE'
    and current_setting('flow.audit_seal', true) = 'on'
    and old.row_hash is null
    and new.row_hash is not null
    and (to_jsonb(new) - seal_cols) = (to_jsonb(old) - seal_cols)
  then
    return new;
  end if;
  if tg_op = 'DELETE'
    and current_setting('flow.audit_purge', true) = 'on'
    and old.created_at < now() - interval '7 years'
  then
    return old;
  end if;
  raise exception 'the audit log is append-only' using errcode = '42501';
end;
$$;
revoke all on function private.audit_log_guard() from public, anon, authenticated, service_role;

create trigger audit_log_append_only
  before insert or update or delete on public.audit_log
  for each row execute function private.audit_log_guard();
create trigger audit_log_no_truncate
  before truncate on public.audit_log
  for each statement execute function private.audit_log_guard();

-- ---------------------------------------------------------------------------
-- 3. The row writer.
-- ---------------------------------------------------------------------------
-- A row as jsonb without the columns never logged.
create function private.audit_clean(p_row jsonb)
returns jsonb
language sql
immutable
set search_path = ''
as $$
  select p_row - array[
    'dek_ciphertext', 'dek_nonce', 'key_ciphertext', 'key_nonce', 'mercury_key', 'idempotency_key'
  ];
$$;
revoke all on function private.audit_clean(jsonb) from public, anon, authenticated, service_role;

-- tg_argv[0]: the column that names the row (default id); a value that is not a uuid leaves entity_id
-- null, and the row's values still say which row it was. tg_argv[1] = 'parts': legs, logged only for a
-- part a person writes (a split part or a loan part).
create or replace function private.audit_row()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid uuid := auth.uid();
  claims jsonb;
  kind text;
  src text;
  cid uuid;
  eid uuid;
  key_col text := coalesce(tg_argv[0], 'id');
  o jsonb;
  n jsonb;
  ov jsonb;
  nv jsonb;
  meta jsonb := '{}'::jsonb;
  key_val text;
  closed date;
  reason text;
begin
  if tg_op <> 'INSERT' then
    o := private.audit_clean(to_jsonb(old));
  end if;
  if tg_op <> 'DELETE' then
    n := private.audit_clean(to_jsonb(new));
  end if;

  -- A connection logs only what the person sets (clients read only granted columns, and the sync's
  -- bookkeeping columns change on every run).
  if tg_table_name = 'connector_connections' then
    o := (select jsonb_object_agg(e.key, e.value) from jsonb_each(o) e where e.key = any(array[
      'company_id', 'provider', 'slot', 'org_label', 'import_from', 'account_labels', 'card_labels',
      'accounts_chosen_at', 'sync_account_ids', 'skip_account_ids', 'account_from']));
    n := (select jsonb_object_agg(e.key, e.value) from jsonb_each(n) e where e.key = any(array[
      'company_id', 'provider', 'slot', 'org_label', 'import_from', 'account_labels', 'card_labels',
      'accounts_chosen_at', 'sync_account_ids', 'skip_account_ids', 'account_from']));
  end if;

  if tg_argv[1] = 'parts' and not (
    coalesce((n ->> 'split_part')::boolean, false) or coalesce((o ->> 'split_part')::boolean, false)
    or n ->> 'loan_id' is not null or o ->> 'loan_id' is not null
  ) then
    return null;
  end if;

  if tg_table_name = 'companies' then
    cid := (coalesce(n, o) ->> 'id')::uuid;
  else
    cid := (coalesce(n, o) ->> 'company_id')::uuid;
  end if;
  -- A company's delete cascades to its rows after the company row is gone: log the company once.
  if tg_op = 'DELETE' and tg_table_name <> 'companies'
    and not exists (select 1 from public.companies c where c.id = cid)
  then
    return null;
  end if;

  key_val := coalesce(n, o) ->> key_col;
  if key_val ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
    eid := key_val::uuid;
  end if;

  if tg_op = 'UPDATE' then
    select jsonb_object_agg(k, o -> k), jsonb_object_agg(k, n -> k)
    into ov, nv
    from jsonb_object_keys(n) k
    where k <> 'updated_at' and (n -> k) is distinct from (o -> k);
    if nv is null then
      return null;
    end if;
  elsif tg_op = 'INSERT' then
    nv := n;
  else
    ov := o;
  end if;

  claims := nullif(current_setting('request.jwt.claims', true), '')::jsonb;
  if uid is not null and nullif(claims ->> 'mcp_tid', '') is not null then
    kind := 'mcp';
    src := 'mcp:' || (claims ->> 'mcp_tid');
  elsif uid is not null then
    kind := 'user';
    src := 'app';
  else
    kind := 'system';
    src := coalesce(
      nullif(current_setting('flow.audit_source', true), ''),
      nullif(claims ->> 'role', ''),
      nullif(current_setting('application_name', true), ''),
      session_user::text
    );
  end if;

  -- The old keys the suggested-category restore reads (decision 0069) stay.
  if tg_table_name = 'transactions' and tg_op = 'UPDATE' then
    meta := jsonb_build_object(
      'category_suggested', o -> 'category_suggested',
      'category_id', o ->> 'category_id'
    );
  end if;
  reason := nullif(current_setting('flow.audit_reason', true), '');
  if reason is not null then
    meta := meta || jsonb_build_object('reason', reason);
  end if;
  if coalesce(n, o) ? 'doc_date' then
    select c.books_closed_through into closed from public.companies c where c.id = cid;
    if closed is not null and least((n ->> 'doc_date')::date, (o ->> 'doc_date')::date) <= closed then
      meta := meta || jsonb_build_object('closed_period', true);
    end if;
  end if;

  insert into public.audit_log (
    company_id, actor_id, actor_kind, source, action, entity, entity_id, meta, old_values, new_values
  )
  values (cid, uid, kind, src, lower(tg_op), tg_table_name, eid, meta, ov, nv);
  return null;
end;
$$;
revoke all on function private.audit_row() from public, anon, authenticated, service_role;

-- ---------------------------------------------------------------------------
-- 4. The tables not audited yet.
-- ---------------------------------------------------------------------------
do $tables$
declare
  t record;
begin
  for t in
    select * from (values
      ('accounts', null, null),
      ('legs', 'id', 'parts'),
      ('journal_entries', 'transaction_id', null),
      ('journal_counter_legs', null, null),
      ('loans', null, null),
      ('loan_rates', null, null),
      ('loan_category_switches', null, null),
      ('loan_schedule_meta', 'loan_id', null),
      ('loan_schedule_rows', 'loan_id', null),
      ('prepaid_schedules', null, null),
      ('prepaid_rows', null, null),
      ('prepaid_refunds', null, null),
      ('transaction_files', null, null),
      ('transaction_notes', null, null),
      ('invoice_paid_marks', 'transaction_id', null),
      ('invoice_payment_links', 'transaction_id', null),
      ('invoice_match_dismissals', 'transaction_id', null),
      ('transfer_matches', 'out_transaction_id', null),
      ('recurring_overrides', null, null),
      ('recurring_matches', 'party_id', null),
      ('recurring_handovers', 'party_id', null),
      ('connector_connections', 'company_id', null),
      ('connector_skips', null, null),
      ('company_integrations', 'company_id', null),
      ('company_viewers', 'user_id', null),
      ('project_values', 'project_id', null),
      ('utility_payers', 'project_id', null),
      ('utility_refund_answers', null, null)
    ) v(tbl, key_col, mode)
  loop
    execute format(
      'create trigger %I after insert or update or delete on public.%I for each row execute function private.audit_row(%s)',
      t.tbl || '_audit',
      t.tbl,
      case
        when t.mode is not null then quote_literal(t.key_col) || ', ' || quote_literal(t.mode)
        when t.key_col is not null then quote_literal(t.key_col)
        else ''
      end
    );
  end loop;
end
$tables$;

-- ---------------------------------------------------------------------------
-- 5. The hash chain.
-- ---------------------------------------------------------------------------
create function private.audit_row_hash(p_prev bytea, p_row public.audit_log, p_seq bigint)
returns bytea
language sql
immutable
set search_path = ''
as $$
  select sha256(p_prev || convert_to(
    p_row.id::text
    || '|' || p_row.company_id::text
    || '|' || coalesce(p_row.actor_id::text, '-')
    || '|' || p_row.actor_kind
    || '|' || coalesce(p_row.source, '-')
    || '|' || p_row.action
    || '|' || p_row.entity
    || '|' || coalesce(p_row.entity_id::text, '-')
    || '|' || p_row.meta::text
    || '|' || coalesce(p_row.old_values::text, '-')
    || '|' || coalesce(p_row.new_values::text, '-')
    || '|' || to_char(p_row.created_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US')
    || '|' || p_seq::text,
    'UTF8'));
$$;
revoke all on function private.audit_row_hash(bytea, public.audit_log, bigint) from public, anon, authenticated, service_role;

create function private.audit_genesis(p_company uuid)
returns bytea
language sql
immutable
set search_path = ''
as $$ select sha256(convert_to('flow-audit:' || p_company::text, 'UTF8')); $$;
revoke all on function private.audit_genesis(uuid) from public, anon, authenticated, service_role;

-- Seals up to p_limit rows, oldest id first within a company. One sealer at a time.
create function private.audit_seal(p_limit integer default 50000)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  r public.audit_log;
  cur uuid;
  seq bigint;
  prev bytea;
  h bytea;
  n integer := 0;
begin
  if not pg_try_advisory_xact_lock(hashtextextended('flow.audit_seal', 0)) then
    return 0;
  end if;
  perform set_config('flow.audit_seal', 'on', true);
  for r in
    select a.* from public.audit_log a
    where a.row_hash is null
    order by a.company_id, a.id
    limit greatest(p_limit, 1)
  loop
    if cur is distinct from r.company_id then
      cur := r.company_id;
      select a.chain_seq, a.row_hash into seq, prev
      from public.audit_log a
      where a.company_id = cur and a.chain_seq is not null
      order by a.chain_seq desc
      limit 1;
      if not found then
        seq := 0;
        prev := private.audit_genesis(cur);
      end if;
    end if;
    seq := seq + 1;
    h := private.audit_row_hash(prev, r, seq);
    update public.audit_log a
    set chain_seq = seq, prev_hash = prev, row_hash = h, sealed_at = clock_timestamp()
    where a.id = r.id;
    prev := h;
    n := n + 1;
  end loop;
  perform set_config('flow.audit_seal', 'off', true);
  return n;
end;
$$;
revoke all on function private.audit_seal(integer) from public, anon, authenticated, service_role;

-- Recomputes a company's chain. ok is false at the first row whose hash, link or place is wrong.
-- A purge (7 years) removes the start of a chain; the first row left is then trusted as the start.
create function private.audit_verify(p_company uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  r public.audit_log;
  prev bytea;
  expect_seq bigint;
  checked bigint := 0;
  first_seq bigint;
begin
  for r in
    select a.* from public.audit_log a
    where a.company_id = p_company and a.chain_seq is not null
    order by a.chain_seq
  loop
    if prev is null then
      first_seq := r.chain_seq;
      prev := case when r.chain_seq = 1 then private.audit_genesis(p_company) else r.prev_hash end;
      expect_seq := r.chain_seq;
    end if;
    if r.chain_seq <> expect_seq or r.prev_hash is distinct from prev
      or r.row_hash is distinct from private.audit_row_hash(prev, r, r.chain_seq)
    then
      return jsonb_build_object(
        'ok', false, 'checked', checked, 'first_bad_seq', r.chain_seq, 'first_bad_id', r.id,
        'first_seq', first_seq,
        'unsealed', (select count(*) from public.audit_log a where a.company_id = p_company and a.row_hash is null));
    end if;
    prev := r.row_hash;
    expect_seq := expect_seq + 1;
    checked := checked + 1;
  end loop;
  return jsonb_build_object(
    'ok', true, 'checked', checked, 'first_bad_seq', null, 'first_bad_id', null,
    'first_seq', first_seq, 'last_seq', expect_seq - 1,
    'unsealed', (select count(*) from public.audit_log a where a.company_id = p_company and a.row_hash is null));
end;
$$;
revoke all on function private.audit_verify(uuid) from public, anon, authenticated, service_role;

-- Rows older than 7 years go; nothing else can delete a row.
create function private.audit_purge()
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  n integer;
begin
  perform set_config('flow.audit_purge', 'on', true);
  -- Only a prefix of each company's chain goes, so the rows left stay one unbroken chain.
  delete from public.audit_log a
  where a.created_at < now() - interval '7 years'
    and a.chain_seq is not null
    and a.chain_seq < coalesce((
      select min(b.chain_seq) from public.audit_log b
      where b.company_id = a.company_id and b.chain_seq is not null
        and b.created_at >= now() - interval '7 years'
    ), 9223372036854775807);
  get diagnostics n = row_count;
  perform set_config('flow.audit_purge', 'off', true);
  return n;
end;
$$;
revoke all on function private.audit_purge() from public, anon, authenticated, service_role;

-- The rows already logged join the chain now.
select private.audit_seal(2000000000);

-- ---------------------------------------------------------------------------
-- 6. Removed notes and files are kept 7 years (decision 0226 amended).
-- ---------------------------------------------------------------------------
do $expire$
declare
  def text;
begin
  def := pg_get_functiondef('private.expire_removed_thread_items()'::regprocedure);
  if pg_temp.anchor_count(def, $a$interval '7 days'$a$) <> 2 then
    raise exception 'expire_removed_thread_items is not the expected definition';
  end if;
  execute replace(def, $a$interval '7 days'$a$, $a$interval '7 years'$a$);
end
$expire$;

-- ---------------------------------------------------------------------------
-- 7. A reopen of closed books needs a reason.
-- ---------------------------------------------------------------------------
do $closed$
declare
  def text;
  a_args constant text := 'p_date date)';
  a_check constant text := $a$    if p_date is not distinct from before then
      raise exception 'nothing to change';
    end if;
$a$;
  a_prior constant text := $a$jsonb_build_object('before', before, 'after', p_date)$a$;
  a_resp constant text := $a$'previous', before, 'undo_kind', 'books_closed'$a$;
  a_hash constant text := $a$hash := 'books_closed|' || coalesce(p_date::text, '');$a$;
  a_update constant text := $a$    update public.companies c set books_closed_through = p_date where c.id = cid;
$a$;
begin
  def := pg_get_functiondef('public.mcp_set_books_closed_through(text,date)'::regprocedure);
  if pg_temp.anchor_count(def, a_args) <> 1 or pg_temp.anchor_count(def, a_check) <> 1
    or pg_temp.anchor_count(def, a_prior) <> 1 or pg_temp.anchor_count(def, a_resp || ')') <> 1
    or pg_temp.anchor_count(def, a_hash) <> 1 or pg_temp.anchor_count(def, a_update) <> 1
  then
    raise exception 'mcp_set_books_closed_through is not the expected definition';
  end if;
  def := replace(def, a_args, 'p_date date, p_reason text DEFAULT NULL)');
  -- A reused key with another reason is a conflict; a call with no reason hashes as before.
  def := replace(def, a_hash, $n$hash := 'books_closed|' || coalesce(p_date::text, '')
    || case when p_reason is null then '' else '|' || btrim(p_reason) end;
  if p_reason is not null and char_length(btrim(p_reason)) not between 3 and 200 then
    return private.mcp_error('validation', 'validation');
  end if;$n$);
  def := replace(def, a_update, a_update || $n$    perform set_config('flow.audit_reason', '', true);
$n$);
  def := replace(def, a_check, a_check || $n$    -- FLOW-1383: moving the date back reopens closed months; the reason goes into the audit log.
    if before is not null and (p_date is null or p_date < before)
      and (p_reason is null or char_length(btrim(p_reason)) not between 3 and 200)
    then
      raise exception 'a reason is required to reopen closed books';
    end if;
    perform set_config('flow.audit_reason', coalesce(btrim(p_reason), ''), true);
$n$);
  def := replace(def, a_prior, $a$jsonb_build_object('before', before, 'after', p_date, 'reason', btrim(p_reason))$a$);
  def := replace(def, a_resp || ')', a_resp || $a$) || case when p_reason is null then '{}'::jsonb
      else jsonb_build_object('reason', btrim(p_reason)) end$a$);
  drop function public.mcp_set_books_closed_through(text, date);
  execute def;
end
$closed$;
revoke all on function public.mcp_set_books_closed_through(text, date, text) from public, anon, authenticated, service_role;
grant execute on function public.mcp_set_books_closed_through(text, date, text) to authenticated;

-- ---------------------------------------------------------------------------
-- 8. Reversing a journal entry.
-- ---------------------------------------------------------------------------
alter table public.journal_entries add column reverses_id uuid;
create unique index journal_entries_reverses_idx on public.journal_entries (company_id, reverses_id)
  where reverses_id is not null;
comment on column public.journal_entries.reverses_id is
  'FLOW-1383: the journal entry this one reverses (mcp_reverse_journal_entry). One reversal per entry.';

create function public.mcp_reverse_journal_entry(
  p_idempotency_key text,
  p_journal_entry_id uuid,
  p_doc_date date default null,
  p_reason text default null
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
  t public.transactions;
  ref text;
  legs jsonb;
  inner_resp jsonb;
  response jsonb;
  new_id uuid;
  on_date date := coalesce(p_doc_date, current_date);
begin
  if p_idempotency_key is null or char_length(p_idempotency_key) not between 1 and 128
    or p_journal_entry_id is null
    or (p_reason is not null and char_length(btrim(p_reason)) not between 1 and 200)
  then
    return private.mcp_error('validation', 'validation');
  end if;

  gate := private.mcp_require_writer();
  if gate ->> 'ok' is distinct from 'true' then
    return gate;
  end if;
  token := (gate ->> 'token_id')::uuid;
  hash := 'reverse_journal_entry|' || p_journal_entry_id::text || '|' || on_date::text || '|'
    || coalesce(btrim(p_reason), '');
  prior := private.mcp_idempotency_lookup(token, p_idempotency_key, hash);
  if prior ->> 'state' = 'replay' then
    return prior -> 'response';
  end if;
  if prior ->> 'state' = 'conflict' then
    return private.mcp_error('conflict', 'conflict');
  end if;

  cid := private.current_company_id();
  select x.* into t from public.transactions x
  where x.id = p_journal_entry_id and x.company_id = cid and x.removed_at is null;
  if not found then
    response := private.mcp_refused('transaction not found');
  elsif not exists (select 1 from public.journal_entries j where j.transaction_id = t.id) then
    response := private.mcp_refused('not a journal entry');
  elsif exists (select 1 from public.prepaid_rows r where r.company_id = cid and r.entry_id = t.id) then
    response := private.mcp_refused('the entry belongs to a prepaid schedule');
  elsif exists (
    select 1 from public.journal_entries j
    join public.transactions x on x.id = j.transaction_id and x.removed_at is null
    where j.company_id = cid and j.reverses_id = t.id
  ) then
    response := private.mcp_refused('the entry is already reversed');
  else
    select j.reference into ref from public.journal_entries j where j.transaction_id = t.id;
    select jsonb_agg(jsonb_strip_nulls(jsonb_build_object(
        'account_id', l.account_id, 'amount_minor', -l.amount_minor, 'project_id', l.project_id))
      order by l.leg_kind, l.ordinal)
    into legs
    from public.legs l
    where l.transaction_id = t.id and l.leg_kind in ('item', 'journal') and not l.draft and l.amount_minor <> 0;

    perform set_config('flow.audit_reason', coalesce(btrim(p_reason), 'reversal'), true);
    perform set_config('flow.journal_direction', t.direction::text, true);
    begin
    inner_resp := public.mcp_create_journal_entry(
      'reverse:' || md5(token::text || ':' || p_idempotency_key),
      on_date,
      t.currency,
      left('Reversal: ' || t.description, 120),
      left('REV ' || coalesce(ref, left(t.id::text, 8)), 60),
      legs
    );
    perform set_config('flow.journal_direction', '', true);
    if inner_resp ->> 'ok' = 'true' then
      new_id := (inner_resp -> 'data' ->> 'id')::uuid;
      update public.journal_entries j set reverses_id = t.id, reason = coalesce(btrim(p_reason), j.reason)
      where j.transaction_id = new_id;
      response := jsonb_build_object('ok', true, 'data', (inner_resp -> 'data') || jsonb_build_object(
        'reverses_id', t.id, 'reason', btrim(p_reason), 'undo_kind', 'journal_entry'));
    else
      response := inner_resp;
    end if;
    exception
      when unique_violation then
        -- Two reversals of one entry at once: the other one won.
        response := private.mcp_refused('the entry is already reversed');
    end;
    perform set_config('flow.audit_reason', '', true);
    perform set_config('flow.journal_direction', '', true);
  end if;

  perform private.mcp_idempotency_store(token, p_idempotency_key, hash, response);
  return response;
end;
$$;
revoke all on function public.mcp_reverse_journal_entry(text, uuid, date, text) from public, anon, authenticated, service_role;

-- A reversal keeps its original's direction: crediting an expense makes an expense line with the
-- opposite amount (a negative expense), not an income line in an expense category, which one-category
-- bookings refuse. Only mcp_reverse_journal_entry sets flow.journal_direction, for its own call.
do $direction$
declare
  def text;
  anchor constant text := $a$direction := case when pnl_sum < 0 then 'income' else 'expense' end;$a$;
begin
  def := pg_get_functiondef('private.post_journal_entry(uuid,date,text,text,text,jsonb)'::regprocedure);
  if pg_temp.anchor_count(def, anchor) <> 1 then
    raise exception 'post_journal_entry is not the expected definition';
  end if;
  execute replace(def, anchor, $n$direction := coalesce(
      nullif(current_setting('flow.journal_direction', true), ''),
      case when pnl_sum < 0 then 'income' else 'expense' end);$n$);

  -- book_line_core takes the bank leg's sign as the direction; a reversal's is the opposite one.
  def := pg_get_functiondef('private.book_line_core(uuid,text,date,text,text,jsonb,uuid,uuid)'::regprocedure);
  if pg_temp.anchor_count(def, $a$  if bank_amt = 0 or (bank_amt > 0) <> (p_direction = 'income') then$a$) <> 1 then
    raise exception 'book_line_core is not the expected definition';
  end if;
  execute replace(def, $a$  if bank_amt = 0 or (bank_amt > 0) <> (p_direction = 'income') then$a$,
    $n$  if bank_amt = 0 or ((bank_amt > 0) <> (p_direction = 'income')
    and coalesce(current_setting('flow.journal_direction', true), '') = '') then$n$);
end
$direction$;
grant execute on function public.mcp_reverse_journal_entry(text, uuid, date, text) to authenticated;

do $refused$
declare
  def text;
  anchor constant text := $a$      when p_message = 'loan_closed' then 'loan closed'$a$;
begin
  def := pg_get_functiondef('private.mcp_refused(text)'::regprocedure);
  if pg_temp.anchor_count(def, anchor) <> 1 then
    raise exception 'mcp_refused is not the expected definition';
  end if;
  def := replace(def, anchor, $n$      -- FLOW-1383: a reopen without a reason, and reversals.
      when p_message in (
        'a reason is required to reopen closed books',
        'the entry is already reversed',
        'the entry is reversed: undo the reversal first',
        'not a journal entry'
      ) then p_message
$n$ || anchor);
  execute def;
end
$refused$;

-- An entry with a live reversal is held: no undo, delete or change of what it books, so the two
-- keep netting to zero. Undo the reversal first. (The holds are prepaid's, 0233, which every write
-- path already asks.)
do $held$
declare
  def text;
  anchor constant text := $a$    when exists (select 1 from public.prepaid_rows r where r.company_id = p_company and r.entry_id = p_txn)
      then 'the entry belongs to a prepaid schedule'$a$;
begin
  def := pg_get_functiondef('private.prepaid_line_held(uuid,uuid)'::regprocedure);
  if pg_temp.anchor_count(def, anchor) <> 1 then
    raise exception 'prepaid_line_held is not the expected definition';
  end if;
  execute replace(def, anchor, anchor || $n$
    -- FLOW-1383: a reversed entry, while its reversal is on the books.
    when exists (
      select 1 from public.journal_entries j
      join public.transactions r on r.company_id = j.company_id and r.id = j.transaction_id and r.removed_at is null
      where j.company_id = p_company and j.reverses_id = p_txn
    ) then 'the entry is reversed: undo the reversal first'$n$);
end
$held$;

-- ---------------------------------------------------------------------------
-- 9. MCP reads. Any member of the company reads, as audit_log_select allows.
-- ---------------------------------------------------------------------------
create function private.audit_entry(a public.audit_log)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'id', a.id,
    'at', a.created_at,
    'actor_kind', a.actor_kind,
    'actor_id', a.actor_id,
    'actor_name', case when a.actor_id is null then null else private.user_display_name(a.actor_id) end,
    'source', a.source,
    'action', a.action,
    'entity', a.entity,
    'entity_id', a.entity_id,
    'reason', a.meta ->> 'reason',
    'closed_period', coalesce((a.meta ->> 'closed_period')::boolean, false),
    'old_values', a.old_values,
    'new_values', a.new_values,
    'sealed', a.row_hash is not null,
    'chain_seq', a.chain_seq
  );
$$;
revoke all on function private.audit_entry(public.audit_log) from public, anon, authenticated, service_role;

create function public.mcp_audit_log(
  p_entity text default null,
  p_entity_id uuid default null,
  p_actor_kind text default null,
  p_action text default null,
  p_from date default null,
  p_to date default null,
  p_limit integer default 50,
  p_offset integer default 0
)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  cid uuid := private.readable_company_id();
  lim integer := least(greatest(coalesce(p_limit, 50), 1), 200);
  off integer := greatest(coalesce(p_offset, 0), 0);
  rows jsonb;
begin
  if cid is null then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  select coalesce(jsonb_agg(private.audit_entry(x) order by x.created_at desc, x.id desc), '[]'::jsonb)
  into rows
  from (
    select a.* from public.audit_log a
    where a.company_id = cid
      and (p_entity is null or a.entity = p_entity)
      and (p_entity_id is null or a.entity_id = p_entity_id)
      and (p_actor_kind is null or a.actor_kind = p_actor_kind)
      and (p_action is null or a.action = p_action)
      and (p_from is null or a.created_at >= p_from::timestamptz)
      and (p_to is null or a.created_at < (p_to + 1)::timestamptz)
    order by a.created_at desc, a.id desc
    limit lim + 1 offset off
  ) x;
  return jsonb_build_object(
    'entries', coalesce((select jsonb_agg(e) from jsonb_array_elements(rows) with ordinality q(e, i) where i <= lim), '[]'::jsonb),
    'has_more', jsonb_array_length(rows) > lim,
    'limit', lim,
    'offset', off
  );
end;
$$;
revoke all on function public.mcp_audit_log(text, uuid, text, text, date, date, integer, integer) from public, anon, authenticated, service_role;
grant execute on function public.mcp_audit_log(text, uuid, text, text, date, date, integer, integer) to authenticated;

-- One line's whole history: the line and every row that points at it (parts, files, notes, links,
-- journal entry), oldest first. Null for another company's or an unknown line with no history.
create function public.mcp_record_history(p_transaction_id uuid, p_limit integer default 200)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  cid uuid := private.readable_company_id();
  lim integer := least(greatest(coalesce(p_limit, 200), 1), 1000);
  rows jsonb;
begin
  if cid is null then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  select coalesce(jsonb_agg(private.audit_entry(x) order by x.created_at, x.id), '[]'::jsonb)
  into rows
  from (
    select a.* from public.audit_log a
    where a.company_id = cid
      and (
        a.entity_id = p_transaction_id
        or (coalesce(a.new_values, a.old_values) ? 'transaction_id'
            and coalesce(a.new_values, a.old_values) ->> 'transaction_id' = p_transaction_id::text)
      )
    order by a.created_at, a.id
    limit lim
  ) x;
  if jsonb_array_length(rows) = 0 and not exists (
    select 1 from public.transactions t where t.id = p_transaction_id and t.company_id = cid
  ) then
    return null;
  end if;
  return jsonb_build_object('transaction_id', p_transaction_id, 'entries', rows,
    'truncated', jsonb_array_length(rows) >= lim);
end;
$$;
revoke all on function public.mcp_record_history(uuid, integer) from public, anon, authenticated, service_role;
grant execute on function public.mcp_record_history(uuid, integer) to authenticated;

create function public.mcp_verify_audit_trail()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  cid uuid := private.readable_company_id();
begin
  if cid is null then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  return private.audit_verify(cid) || jsonb_build_object('company_id', cid);
end;
$$;
revoke all on function public.mcp_verify_audit_trail() from public, anon, authenticated, service_role;
grant execute on function public.mcp_verify_audit_trail() to authenticated;

-- What changed after the books were closed: writes flagged closed_period, and every move of the
-- books-closed date, newest first.
create function public.mcp_changes_after_close(p_limit integer default 50, p_offset integer default 0)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  cid uuid := private.readable_company_id();
  lim integer := least(greatest(coalesce(p_limit, 50), 1), 200);
  off integer := greatest(coalesce(p_offset, 0), 0);
  rows jsonb;
begin
  if cid is null then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  select coalesce(jsonb_agg(private.audit_entry(x) order by x.created_at desc, x.id desc), '[]'::jsonb)
  into rows
  from (
    select a.* from public.audit_log a
    where a.company_id = cid
      and (
        a.meta ->> 'closed_period' = 'true'
        or (a.entity = 'companies' and a.action = 'update' and a.new_values ? 'books_closed_through')
      )
    order by a.created_at desc, a.id desc
    limit lim + 1 offset off
  ) x;
  return jsonb_build_object(
    'books_closed_through', (select c.books_closed_through from public.companies c where c.id = cid),
    'entries', coalesce((select jsonb_agg(e) from jsonb_array_elements(rows) with ordinality q(e, i) where i <= lim), '[]'::jsonb),
    'has_more', jsonb_array_length(rows) > lim,
    'limit', lim,
    'offset', off
  );
end;
$$;
revoke all on function public.mcp_changes_after_close(integer, integer) from public, anon, authenticated, service_role;
grant execute on function public.mcp_changes_after_close(integer, integer) to authenticated;

-- ---------------------------------------------------------------------------
-- 10. The jobs. Missing pg_cron skips them with a notice, as the other jobs do.
-- ---------------------------------------------------------------------------
do $cron$
begin
  if not exists (select 1 from pg_extension where extname = 'pg_cron') then
    raise notice 'flow-audit-seal and flow-audit-purge skipped: pg_cron is missing';
    return;
  end if;
  if exists (select 1 from cron.job j where j.jobname = 'flow-audit-seal') then
    perform cron.unschedule('flow-audit-seal');
  end if;
  perform cron.schedule('flow-audit-seal', '*/5 * * * *', $job$ select private.audit_seal(); $job$);
  if exists (select 1 from cron.job j where j.jobname = 'flow-audit-purge') then
    perform cron.unschedule('flow-audit-purge');
  end if;
  perform cron.schedule('flow-audit-purge', '19 3 * * *', $job$ select private.audit_purge(); $job$);
end
$cron$;

drop function pg_temp.anchor_count(text, text);

commit;
