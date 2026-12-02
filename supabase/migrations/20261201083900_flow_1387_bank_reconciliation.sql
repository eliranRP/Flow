-- FLOW-1387. Bank reconciliation. Decision 0276.
--
-- A reconciliation ties one bank account's lines to its statement: the statement's date and ending
-- balance, the opening balance (the account's last finished reconciliation's ending balance, or the
-- one given for the first), and the lines cleared on that statement. It can finish only when the
-- opening balance plus the cleared lines equals the ending balance. Finishing locks the cleared lines'
-- money (amount, currency, dates, posting, removal) against a person's change; their coding (project,
-- category) stays free. A bank sync is never refused: a change it brings to a reconciled line shows as
-- changed_since in the reconciliation. Reopening needs a reason, kept in the audit trail.
--
-- A bank account is a Mercury account (the line's provider_meta account_id). MCP only: start,
-- clear, finish, reopen and delete (owner or editor, idempotency key, undo), list and get (any member).

begin;

create or replace function pg_temp.anchor_count(p_def text, p_anchor text)
returns integer
language sql
immutable
as $$ select (length(p_def) - length(replace(p_def, p_anchor, ''))) / length(p_anchor); $$;

-- ---------------------------------------------------------------------------
-- 1. The tables.
-- ---------------------------------------------------------------------------
create table public.bank_reconciliations (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies (id) on delete cascade,
  bank_account_id text not null check (char_length(bank_account_id) between 1 and 200),
  currency text not null check (currency ~ '^[A-Z]{3}$'),
  statement_date date not null,
  opening_balance_minor bigint not null,
  ending_balance_minor bigint not null,
  status text not null default 'open' check (status in ('open', 'finished')),
  finished_at timestamptz,
  finished_by uuid references auth.users (id) on delete set null,
  created_by uuid references auth.users (id) on delete set null default auth.uid(),
  created_at timestamptz not null default now(),
  constraint bank_reconciliations_company_id_id_key unique (company_id, id),
  constraint bank_reconciliations_finished check ((status = 'finished') = (finished_at is not null))
);
-- One open reconciliation per account at a time, and one per statement date.
create unique index bank_reconciliations_one_open on public.bank_reconciliations (company_id, bank_account_id)
  where status = 'open';
create unique index bank_reconciliations_one_date on public.bank_reconciliations (company_id, bank_account_id, statement_date);
create index bank_reconciliations_finished_by_idx on public.bank_reconciliations (finished_by) where finished_by is not null;
create index bank_reconciliations_created_by_idx on public.bank_reconciliations (created_by) where created_by is not null;

comment on table public.bank_reconciliations is
  'FLOW-1387 (decision 0276): one bank account''s statement. Finished when opening plus cleared equals ending; its cleared lines are then locked. Written only by the reconciliation MCP tools.';

create table public.bank_reconciliation_lines (
  company_id uuid not null references public.companies (id) on delete cascade,
  reconciliation_id uuid not null,
  transaction_id uuid not null,
  amount_minor bigint not null,
  cash_date date not null,
  primary key (reconciliation_id, transaction_id),
  -- A line clears on one statement only.
  constraint bank_reconciliation_lines_once unique (company_id, transaction_id),
  constraint bank_reconciliation_lines_rec_fkey foreign key (company_id, reconciliation_id)
    references public.bank_reconciliations (company_id, id) on delete cascade,
  constraint bank_reconciliation_lines_line_fkey foreign key (company_id, transaction_id)
    references public.transactions (company_id, id) on delete cascade
);

create index bank_reconciliation_lines_rec_idx on public.bank_reconciliation_lines (company_id, reconciliation_id);

comment on table public.bank_reconciliation_lines is
  'FLOW-1387: a line cleared on a statement, with its amount and cash date as cleared (a later sync change shows against them).';

alter table public.bank_reconciliations enable row level security;
alter table public.bank_reconciliation_lines enable row level security;
create policy bank_reconciliations_select on public.bank_reconciliations
  for select to authenticated using (company_id = (select private.readable_company_id()));
create policy bank_reconciliation_lines_select on public.bank_reconciliation_lines
  for select to authenticated using (company_id = (select private.readable_company_id()));
revoke all on public.bank_reconciliations, public.bank_reconciliation_lines from public, anon, authenticated;
grant select on public.bank_reconciliations, public.bank_reconciliation_lines to authenticated;

create trigger bank_reconciliations_audit
  after insert or update or delete on public.bank_reconciliations
  for each row execute function private.audit_row();
create trigger bank_reconciliation_lines_audit
  after insert or update or delete on public.bank_reconciliation_lines
  for each row execute function private.audit_row('transaction_id');

-- ---------------------------------------------------------------------------
-- 2. The lock on reconciled lines.
-- ---------------------------------------------------------------------------
create function private.line_reconciled(p_company uuid, p_txn uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.bank_reconciliation_lines l
    join public.bank_reconciliations r on r.id = l.reconciliation_id and r.company_id = l.company_id
    where l.company_id = p_company and l.transaction_id = p_txn and r.status = 'finished');
$$;

-- A person's change to a reconciled line's money is refused; a sync (no user) is not.
create function private.reconciled_guard_update()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if auth.uid() is not null and private.line_reconciled(old.company_id, old.id) then
    raise exception 'the line is reconciled';
  end if;
  return new;
end;
$$;

-- A hard delete of a reconciled line is refused for everyone, but with its company.
create function private.reconciled_guard_delete()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if exists (select 1 from public.companies c where c.id = old.company_id)
    and private.line_reconciled(old.company_id, old.id)
  then
    raise exception 'the line is reconciled';
  end if;
  return old;
end;
$$;

create trigger transactions_reconciled_held
  before update on public.transactions
  for each row
  when (old.amount_gross is distinct from new.amount_gross
    or old.amount_original is distinct from new.amount_original
    or old.currency is distinct from new.currency
    or old.cash_date is distinct from new.cash_date
    or old.line_status is distinct from new.line_status
    or old.removed_at is distinct from new.removed_at
    or old.direction is distinct from new.direction)
  execute function private.reconciled_guard_update();
create trigger transactions_reconciled_held_delete
  before delete on public.transactions
  for each row
  execute function private.reconciled_guard_delete();

revoke all on function private.line_reconciled(uuid, uuid) from public, anon, authenticated, service_role;
revoke all on function private.reconciled_guard_update() from public, anon, authenticated, service_role;
revoke all on function private.reconciled_guard_delete() from public, anon, authenticated, service_role;

-- ---------------------------------------------------------------------------
-- 3. The engine.
-- ---------------------------------------------------------------------------
-- The lines of a bank account that can clear on a statement: posted, not removed, paid on or before
-- the statement date, not cleared on another statement.
create function private.reconcile_candidates(p_company uuid, p_rec uuid)
returns table (transaction_id uuid, cash_date date, amount_minor bigint, description text, cleared boolean)
language sql
stable
security definer
set search_path = ''
as $$
  select t.id, coalesce(t.cash_date, t.doc_date), t.amount_gross, t.description,
    exists (select 1 from public.bank_reconciliation_lines l where l.reconciliation_id = r.id and l.transaction_id = t.id)
  from public.bank_reconciliations r
  join public.transactions t
    on t.company_id = r.company_id and t.provider_meta ->> 'account_id' = r.bank_account_id
   and t.removed_at is null and t.line_status = 'posted' and t.currency = r.currency
   and coalesce(t.cash_date, t.doc_date) <= r.statement_date
  where r.company_id = p_company and r.id = p_rec
    and not exists (
      select 1 from public.bank_reconciliation_lines l
      where l.company_id = t.company_id and l.transaction_id = t.id and l.reconciliation_id <> r.id);
$$;

create function private.reconcile_json(p_company uuid, p_rec uuid, p_lines boolean)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  with r as (
    select x.* from public.bank_reconciliations x where x.company_id = p_company and x.id = p_rec
  ), c as (
    select coalesce(sum(l.amount_minor), 0)::bigint as cleared, count(*) as n
    from public.bank_reconciliation_lines l where l.company_id = p_company and l.reconciliation_id = p_rec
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
      select jsonb_agg(jsonb_build_object('transaction_id', l.transaction_id,
          'cleared_amount_minor', l.amount_minor, 'cleared_cash_date', l.cash_date,
          'amount_minor', t.amount_gross, 'cash_date', coalesce(t.cash_date, t.doc_date),
          'removed', t.removed_at is not null or t.line_status <> 'posted') order by l.cash_date)
      from public.bank_reconciliation_lines l
      join public.transactions t on t.id = l.transaction_id and t.company_id = l.company_id
      where l.company_id = p_company and l.reconciliation_id = p_rec
        and (t.amount_gross <> l.amount_minor or coalesce(t.cash_date, t.doc_date) <> l.cash_date
          or t.removed_at is not null or t.line_status <> 'posted')), '[]'::jsonb),
    'created_at', r.created_at
  ) || case when p_lines then jsonb_build_object(
    'lines', coalesce((
      select jsonb_agg(jsonb_build_object('transaction_id', q.transaction_id, 'cash_date', q.cash_date,
          'amount_minor', q.amount_minor, 'description', q.description, 'cleared', q.cleared)
        order by q.cash_date, q.transaction_id)
      from private.reconcile_candidates(p_company, p_rec) q), '[]'::jsonb))
    else '{}'::jsonb end
  from r, c;
$$;

create function private.reconcile_snapshot(p_company uuid, p_rec uuid)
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
      from public.bank_reconciliation_lines l where l.company_id = p_company and l.reconciliation_id = p_rec), '[]'::jsonb));
$$;

create function private.reconcile_apply(p_company uuid, p_rec uuid, p_target jsonb)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  delete from public.bank_reconciliation_lines l where l.company_id = p_company and l.reconciliation_id = p_rec;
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
end;
$$;

create function private.undo_reconcile_write(p_company uuid, p_write private.mcp_writes)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  rid uuid := (p_write.prior ->> 'reconciliation_id')::uuid;
  target jsonb := p_write.prior -> 'before' -> 'reconciliation';
begin
  perform 1 from public.bank_reconciliations x where x.company_id = p_company and x.id = rid for update;
  if private.reconcile_snapshot(p_company, rid) is distinct from p_write.prior -> 'after' then
    return private.mcp_error('conflict', 'conflict');
  end if;
  -- Undoing a finish or a reopen changes a finished statement: only the account's latest, as reopen.
  if p_write.kind in ('reconcile_finish', 'reconcile_reopen') and exists (
    select 1 from public.bank_reconciliations x
    where x.company_id = p_company and x.bank_account_id = target ->> 'bank_account_id'
      and x.statement_date > (target ->> 'statement_date')::date)
  then
    return private.mcp_refused('reopen the later reconciliation first');
  end if;
  -- Undoing a delete puts the statement back only while no other took its place.
  if p_write.kind = 'reconcile_delete' and exists (
    select 1 from public.bank_reconciliations x
    where x.company_id = p_company and x.bank_account_id = target ->> 'bank_account_id' and x.id <> rid
      and (x.status = 'open' or x.statement_date >= (target ->> 'statement_date')::date))
  then
    return private.mcp_error('conflict', 'conflict');
  end if;
  perform set_config('flow.audit_reason', 'undo ' || p_write.kind, true);
  perform private.reconcile_apply(p_company, rid, p_write.prior -> 'before');
  perform set_config('flow.audit_reason', '', true);
  update private.mcp_writes set undone_at = clock_timestamp() where id = p_write.id and undone_at is null;
  return jsonb_build_object('ok', true, 'data', jsonb_build_object('kind', p_write.kind, 'id', rid));
end;
$$;

revoke all on function private.reconcile_candidates(uuid, uuid) from public, anon, authenticated, service_role;
revoke all on function private.reconcile_json(uuid, uuid, boolean) from public, anon, authenticated, service_role;
revoke all on function private.reconcile_snapshot(uuid, uuid) from public, anon, authenticated, service_role;
revoke all on function private.reconcile_apply(uuid, uuid, jsonb) from public, anon, authenticated, service_role;
revoke all on function private.undo_reconcile_write(uuid, private.mcp_writes) from public, anon, authenticated, service_role;

-- The common head of a write: validation is the caller's; this gates, looks the key up, and returns
-- either a final response (replay, conflict, refusal) or null with the token and company set.
create function private.reconcile_begin(p_key text, p_hash text, out o_response jsonb, out o_token uuid, out o_company uuid)
language plpgsql
security definer
set search_path = ''
as $$
declare
  gate jsonb;
  prior jsonb;
begin
  gate := private.mcp_require_writer();
  if gate ->> 'ok' is distinct from 'true' then
    o_response := gate;
    return;
  end if;
  o_token := (gate ->> 'token_id')::uuid;
  prior := private.mcp_idempotency_lookup(o_token, p_key, p_hash);
  if prior ->> 'state' = 'replay' then
    o_response := prior -> 'response';
  elsif prior ->> 'state' = 'conflict' then
    o_response := private.mcp_error('conflict', 'conflict');
  else
    o_company := private.current_company_id();
  end if;
end;
$$;
revoke all on function private.reconcile_begin(text, text) from public, anon, authenticated, service_role;

-- ---------------------------------------------------------------------------
-- 4. The MCP tools.
-- ---------------------------------------------------------------------------
create function public.mcp_start_reconciliation(
  p_idempotency_key text,
  p_bank_account_id text,
  p_statement_date date,
  p_ending_balance_minor bigint,
  p_opening_balance_minor bigint default null,
  p_clear_all boolean default true
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  head record;
  hash text;
  response jsonb;
  rid uuid := gen_random_uuid();
  cur text;
  last_rec public.bank_reconciliations%rowtype;
  opening bigint;
begin
  if p_idempotency_key is null or char_length(p_idempotency_key) not between 1 and 128
    or p_bank_account_id is null or char_length(p_bank_account_id) not between 1 and 200
    or p_statement_date is null or p_ending_balance_minor is null
  then
    return private.mcp_error('validation', 'validation');
  end if;
  hash := 'reconcile_start|' || p_bank_account_id || '|' || p_statement_date || '|' || p_ending_balance_minor
    || '|' || coalesce(p_opening_balance_minor::text, '') || '|' || coalesce(p_clear_all, true);
  select * into head from private.reconcile_begin(p_idempotency_key, hash);
  if head.o_response is not null then
    return head.o_response;
  end if;

  response := private.mcp_error('refused', 'The write was refused.');
  begin
    if p_statement_date > current_date then
      raise exception 'the statement date is after today';
    end if;
    select min(t.currency) into cur from public.transactions t
    where t.company_id = head.o_company and t.provider_meta ->> 'account_id' = p_bank_account_id;
    if cur is null then
      raise exception 'bank account not found';
    end if;
    if exists (select 1 from public.bank_reconciliations x
               where x.company_id = head.o_company and x.bank_account_id = p_bank_account_id and x.status = 'open') then
      raise exception 'a reconciliation of this account is open';
    end if;
    select * into last_rec from public.bank_reconciliations x
    where x.company_id = head.o_company and x.bank_account_id = p_bank_account_id
    order by x.statement_date desc limit 1;
    if found and last_rec.statement_date >= p_statement_date then
      raise exception 'the statement date is not after the last reconciliation';
    end if;
    opening := coalesce(p_opening_balance_minor, last_rec.ending_balance_minor);
    if opening is null then
      raise exception 'the first reconciliation needs opening_balance_minor';
    end if;
    if found and p_opening_balance_minor is not null and p_opening_balance_minor <> last_rec.ending_balance_minor then
      raise exception 'opening_balance_minor must be the last reconciliation''s ending balance';
    end if;

    insert into public.bank_reconciliations (id, company_id, bank_account_id, currency, statement_date,
      opening_balance_minor, ending_balance_minor)
    values (rid, head.o_company, p_bank_account_id, cur, p_statement_date, opening, p_ending_balance_minor);
    if coalesce(p_clear_all, true) then
      insert into public.bank_reconciliation_lines (company_id, reconciliation_id, transaction_id, amount_minor, cash_date)
      select head.o_company, rid, q.transaction_id, q.amount_minor, q.cash_date
      from private.reconcile_candidates(head.o_company, rid) q;
    end if;

    insert into private.mcp_writes (token_id, user_id, company_id, kind, prior)
    values (head.o_token, auth.uid(), head.o_company, 'reconcile_start', jsonb_build_object(
      'reconciliation_id', rid, 'before', jsonb_build_object('reconciliation', null, 'lines', '[]'::jsonb),
      'after', private.reconcile_snapshot(head.o_company, rid)));
    response := jsonb_build_object('ok', true, 'data', private.reconcile_json(head.o_company, rid, false)
      || jsonb_build_object('undo_kind', 'reconcile_start'));
  exception
    when deadlock_detected or serialization_failure or lock_not_available then
      return private.mcp_error('unavailable', 'retry');
    when unique_violation then
      response := private.mcp_refused('a reconciliation of this account is open');
    when others then
      response := private.mcp_refused(sqlerrm);
  end;
  perform private.mcp_idempotency_store(head.o_token, p_idempotency_key, hash, response);
  return response;
end;
$$;

-- Clears (p_cleared true) or uncleares lines on an open reconciliation.
create function public.mcp_clear_reconciliation_lines(
  p_idempotency_key text,
  p_reconciliation_id uuid,
  p_transaction_ids uuid[],
  p_cleared boolean
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  head record;
  hash text;
  response jsonb;
  before jsonb;
  bad integer;
begin
  if p_idempotency_key is null or char_length(p_idempotency_key) not between 1 and 128
    or p_reconciliation_id is null or p_transaction_ids is null or p_cleared is null
    or cardinality(p_transaction_ids) not between 1 and 500
  then
    return private.mcp_error('validation', 'validation');
  end if;
  hash := 'reconcile_clear|' || p_reconciliation_id || '|' || p_cleared || '|'
    || array_to_string(array(select x::text from unnest(p_transaction_ids) x order by 1), ',');
  select * into head from private.reconcile_begin(p_idempotency_key, hash);
  if head.o_response is not null then
    return head.o_response;
  end if;

  response := private.mcp_error('refused', 'The write was refused.');
  begin
    perform 1 from public.bank_reconciliations x
    where x.company_id = head.o_company and x.id = p_reconciliation_id for update;
    if not found then
      raise exception 'reconciliation not found';
    end if;
    if (select x.status from public.bank_reconciliations x where x.id = p_reconciliation_id) <> 'open' then
      raise exception 'the reconciliation is finished';
    end if;
    before := private.reconcile_snapshot(head.o_company, p_reconciliation_id);
    if p_cleared then
      select count(*) into bad from unnest(p_transaction_ids) x
      where not exists (select 1 from private.reconcile_candidates(head.o_company, p_reconciliation_id) q where q.transaction_id = x);
      if bad > 0 then
        raise exception 'a line is not on this account''s statement';
      end if;
      insert into public.bank_reconciliation_lines (company_id, reconciliation_id, transaction_id, amount_minor, cash_date)
      select head.o_company, p_reconciliation_id, q.transaction_id, q.amount_minor, q.cash_date
      from private.reconcile_candidates(head.o_company, p_reconciliation_id) q
      where q.transaction_id = any(p_transaction_ids) and not q.cleared;
    else
      delete from public.bank_reconciliation_lines l
      where l.company_id = head.o_company and l.reconciliation_id = p_reconciliation_id
        and l.transaction_id = any(p_transaction_ids);
    end if;
    insert into private.mcp_writes (token_id, user_id, company_id, kind, prior)
    values (head.o_token, auth.uid(), head.o_company, 'reconcile_clear', jsonb_build_object(
      'reconciliation_id', p_reconciliation_id, 'before', before,
      'after', private.reconcile_snapshot(head.o_company, p_reconciliation_id)));
    response := jsonb_build_object('ok', true, 'data', private.reconcile_json(head.o_company, p_reconciliation_id, false)
      || jsonb_build_object('undo_kind', 'reconcile_clear'));
  exception
    when deadlock_detected or serialization_failure or lock_not_available then
      return private.mcp_error('unavailable', 'retry');
    when others then
      response := private.mcp_refused(sqlerrm);
  end;
  perform private.mcp_idempotency_store(head.o_token, p_idempotency_key, hash, response);
  return response;
end;
$$;

-- p_action: finish (the difference must be 0), reopen (the account's latest finished one; p_reason
-- required) or delete (an open one).
create function public.mcp_set_reconciliation(
  p_idempotency_key text,
  p_reconciliation_id uuid,
  p_action text,
  p_reason text default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  head record;
  hash text;
  response jsonb;
  r public.bank_reconciliations%rowtype;
  before jsonb;
  diff bigint;
  kind text;
begin
  if p_idempotency_key is null or char_length(p_idempotency_key) not between 1 and 128
    or p_reconciliation_id is null or p_action is null or p_action not in ('finish', 'reopen', 'delete')
    or (p_action = 'reopen' and (p_reason is null or char_length(btrim(p_reason)) not between 3 and 200))
    or (p_action <> 'reopen' and p_reason is not null)
  then
    return private.mcp_error('validation', 'validation');
  end if;
  hash := 'reconcile_' || p_action || '|' || p_reconciliation_id || '|' || coalesce(btrim(p_reason), '');
  select * into head from private.reconcile_begin(p_idempotency_key, hash);
  if head.o_response is not null then
    return head.o_response;
  end if;

  kind := 'reconcile_' || p_action;
  response := private.mcp_error('refused', 'The write was refused.');
  begin
    select * into r from public.bank_reconciliations x
    where x.company_id = head.o_company and x.id = p_reconciliation_id for update;
    if not found then
      raise exception 'reconciliation not found';
    end if;
    before := private.reconcile_snapshot(head.o_company, r.id);
    if p_action = 'finish' then
      if r.status <> 'open' then
        raise exception 'the reconciliation is finished';
      end if;
      diff := (private.reconcile_json(head.o_company, r.id, false) ->> 'difference_minor')::bigint;
      if diff <> 0 then
        raise exception 'the reconciliation does not balance';
      end if;
      update public.bank_reconciliations x set status = 'finished', finished_at = now(), finished_by = auth.uid()
      where x.id = r.id;
    elsif p_action = 'reopen' then
      if r.status <> 'finished' then
        raise exception 'the reconciliation is open';
      end if;
      if exists (select 1 from public.bank_reconciliations x
                 where x.company_id = r.company_id and x.bank_account_id = r.bank_account_id
                   and x.statement_date > r.statement_date) then
        raise exception 'reopen the later reconciliation first';
      end if;
      perform set_config('flow.audit_reason', btrim(p_reason), true);
      update public.bank_reconciliations x set status = 'open', finished_at = null, finished_by = null
      where x.id = r.id;
      perform set_config('flow.audit_reason', '', true);
    else
      if r.status <> 'open' then
        raise exception 'the reconciliation is finished';
      end if;
      perform private.reconcile_apply(head.o_company, r.id, jsonb_build_object('reconciliation', null));
    end if;
    insert into private.mcp_writes (token_id, user_id, company_id, kind, prior)
    values (head.o_token, auth.uid(), head.o_company, kind, jsonb_build_object(
      'reconciliation_id', r.id, 'before', before, 'after', private.reconcile_snapshot(head.o_company, r.id)));
    response := jsonb_build_object('ok', true, 'data',
      case when p_action = 'delete' then jsonb_build_object('reconciliation_id', r.id, 'deleted', true)
        else private.reconcile_json(head.o_company, r.id, false) end
      || jsonb_build_object('undo_kind', kind));
  exception
    when deadlock_detected or serialization_failure or lock_not_available then
      return private.mcp_error('unavailable', 'retry');
    when unique_violation then
      response := private.mcp_refused('a reconciliation of this account is open');
    when others then
      response := private.mcp_refused(sqlerrm);
  end;
  perform private.mcp_idempotency_store(head.o_token, p_idempotency_key, hash, response);
  return response;
end;
$$;

create function public.mcp_list_reconciliations(p_bank_account_id text default null)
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
  return jsonb_build_object(
    'reconciliations', coalesce((
      select jsonb_agg(private.reconcile_json(cid, x.id, false) order by x.bank_account_id, x.statement_date desc)
      from public.bank_reconciliations x
      where x.company_id = cid and (p_bank_account_id is null or x.bank_account_id = p_bank_account_id)), '[]'::jsonb),
    -- Lines on a bank account dated on or before its last finished statement that no statement holds:
    -- usually a late sync. They belong on the next reconciliation.
    'unreconciled_before_last', coalesce((
      select jsonb_agg(jsonb_build_object('bank_account_id', q.bank_account_id, 'lines', q.n, 'amount_minor', q.m))
      from (
        select x.bank_account_id, count(*) as n, sum(t.amount_gross)::bigint as m
        from public.bank_reconciliations x
        join public.transactions t on t.company_id = x.company_id and t.provider_meta ->> 'account_id' = x.bank_account_id
          and t.removed_at is null and t.line_status = 'posted' and coalesce(t.cash_date, t.doc_date) <= x.statement_date
        where x.company_id = cid and x.status = 'finished'
          and (p_bank_account_id is null or x.bank_account_id = p_bank_account_id)
          and x.statement_date = (select max(y.statement_date) from public.bank_reconciliations y
                                  where y.company_id = cid and y.bank_account_id = x.bank_account_id and y.status = 'finished')
          and not exists (select 1 from public.bank_reconciliation_lines l where l.company_id = cid and l.transaction_id = t.id)
        group by x.bank_account_id
      ) q), '[]'::jsonb));
end;
$$;

create function public.mcp_get_reconciliation(p_reconciliation_id uuid)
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
  if not exists (select 1 from public.bank_reconciliations x where x.company_id = cid and x.id = p_reconciliation_id) then
    return null;
  end if;
  return private.reconcile_json(cid, p_reconciliation_id, true);
end;
$$;

do $grants$
declare
  fn text;
begin
  foreach fn in array array[
    'public.mcp_start_reconciliation(text,text,date,bigint,bigint,boolean)',
    'public.mcp_clear_reconciliation_lines(text,uuid,uuid[],boolean)',
    'public.mcp_set_reconciliation(text,uuid,text,text)',
    'public.mcp_list_reconciliations(text)',
    'public.mcp_get_reconciliation(uuid)'
  ] loop
    execute format('revoke all on function %s from public, anon, authenticated, service_role', fn);
    execute format('grant execute on function %s to authenticated', fn);
  end loop;
end
$grants$;

-- ---------------------------------------------------------------------------
-- 5. The write kinds: the check constraints, mcp_refused, mcp_undo.
-- ---------------------------------------------------------------------------
do $kinds$
declare
  def text;
  kinds constant text := $k$'reconcile_start'::text, 'reconcile_clear'::text, 'reconcile_finish'::text, 'reconcile_reopen'::text, 'reconcile_delete'::text$k$;
begin
  def := (select pg_get_constraintdef(oid) from pg_constraint
          where conrelid = 'private.mcp_writes'::regclass and conname = 'mcp_writes_kind_check');
  if pg_temp.anchor_count(def, ']))') <> 1 then
    raise exception 'mcp_writes_kind_check is not the expected definition';
  end if;
  execute 'alter table private.mcp_writes drop constraint mcp_writes_kind_check';
  execute 'alter table private.mcp_writes add constraint mcp_writes_kind_check '
    || replace(def, ']))', ', ' || kinds || ']))');

  def := (select pg_get_constraintdef(oid) from pg_constraint
          where conrelid = 'private.mcp_writes'::regclass and conname = 'mcp_writes_target');
  if right(def, 1) <> ')' then
    raise exception 'mcp_writes_target is not the expected definition';
  end if;
  execute 'alter table private.mcp_writes drop constraint mcp_writes_target';
  execute 'alter table private.mcp_writes add constraint mcp_writes_target '
    || left(def, length(def) - 1)
    || ' OR ((kind = ANY (ARRAY[' || kinds || '])) AND (prior ? ''reconciliation_id''::text) AND (prior ? ''before''::text) AND (prior ? ''after''::text)))';
end
$kinds$;

do $refused$
declare
  def text;
  anchor constant text := $a$      when p_message = 'loan_closed' then 'loan closed'$a$;
begin
  def := pg_get_functiondef('private.mcp_refused(text)'::regprocedure);
  if pg_temp.anchor_count(def, anchor) <> 1 then
    raise exception 'mcp_refused is not the expected definition';
  end if;
  def := replace(def, anchor, $n$      -- FLOW-1387: bank reconciliation.
      when p_message in (
        'the line is reconciled',
        'bank account not found',
        'reconciliation not found',
        'the statement date is after today',
        'a reconciliation of this account is open',
        'the statement date is not after the last reconciliation',
        'the first reconciliation needs opening_balance_minor',
        'opening_balance_minor must be the last reconciliation''s ending balance',
        'the reconciliation is finished',
        'the reconciliation is open',
        'the reconciliation does not balance',
        'reopen the later reconciliation first',
        'a line is not on this account''s statement'
      ) then p_message
$n$ || anchor);
  execute def;
end
$refused$;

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
  def := replace(def, a_kinds,
    $n$p_kind not in ('reconcile_start', 'reconcile_clear', 'reconcile_finish', 'reconcile_reopen', 'reconcile_delete', $n$);
  def := replace(def, a_lookup, a_lookup || $n$
        or (p_kind in ('reconcile_start', 'reconcile_clear', 'reconcile_finish', 'reconcile_reopen', 'reconcile_delete')
          and w.kind = p_kind and w.prior->>'reconciliation_id' = p_id::text)$n$);
  def := replace(def, a_branch, $n$    elsif p_kind in ('reconcile_start', 'reconcile_clear', 'reconcile_finish', 'reconcile_reopen', 'reconcile_delete') then
      -- FLOW-1387: the reconciliation goes back while it reads as the write left it.
      response := private.undo_reconcile_write(cid, rec);
$n$ || a_branch);
  execute def;
end
$undo$;

drop function pg_temp.anchor_count(text, text);

commit;
