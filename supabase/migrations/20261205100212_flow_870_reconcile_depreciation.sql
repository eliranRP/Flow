-- FLOW-870. Bank reconciliation (FLOW-1387, decision 0276), fixed assets (FLOW-1385, decision 0274) and the loan
-- review confirm (FLOW-1423):
-- 1. private.reconcile_json: get_reconciliation's lines[] stop at 2000 (by cash date, then id); lines_truncated says
--    whether more were left out. The summary figures (cleared, difference, changed_since) still count every line.
-- 2. The reconciled-line lock (transactions_reconciled_held) also holds doc_date (the cash date's fallback) and the
--    line's bank account (provider_meta account_id), as decision 0276 says: the dates are locked.
-- 3. private.reconcile_lock: the reconciliation writes of one bank account (start, finish, reopen, delete, and their
--    undo) take a transaction advisory lock on the company and account, so their checks ("no open one", "the latest
--    one") read a settled state. A wait past lock_timeout answers unavailable (retry).
-- 4. private.fa_check: placed_in_service is on or after 1950-01-01 ('placed_in_service is before 1950').
-- 5. private.confirm_loan_review: a confirm (not the dry run) holds every line of the loan (for no key update, by id)
--    before it reads the flagged parts, so a sync waits until it has cleared them.
-- Each new wait ends after 5 s (lock_timeout on the function) as lock_not_available, which the tools answer as
-- unavailable and do not keep in the idempotency store; the statement timeout would end it as a kept refusal.
-- Functions in private are replaced whole (none has been patched since its migration); the public tools and
-- mcp_refused are patched in place, each anchor found exactly once or the migration fails. Signatures and grants
-- do not change.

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
-- 1. get_reconciliation's lines: at most 2000.
-- ---------------------------------------------------------------------------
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
          order by n.i)
        from n where n.i <= 2000), '[]'::jsonb),
      'lines_truncated', exists (select 1 from n where n.i > 2000))
  ) else '{}'::jsonb end
  from r, c;
$$;

revoke all on function private.reconcile_json(uuid, uuid, boolean) from public, anon, authenticated, service_role;

-- ---------------------------------------------------------------------------
-- 2. The reconciled-line lock holds the line's doc_date and bank account too.
-- ---------------------------------------------------------------------------
drop trigger transactions_reconciled_held on public.transactions;
create trigger transactions_reconciled_held
  before update on public.transactions
  for each row
  when (old.amount_gross is distinct from new.amount_gross
    or old.amount_original is distinct from new.amount_original
    or old.currency is distinct from new.currency
    or old.cash_date is distinct from new.cash_date
    or old.doc_date is distinct from new.doc_date
    or (old.provider_meta ->> 'account_id') is distinct from (new.provider_meta ->> 'account_id')
    or old.line_status is distinct from new.line_status
    or old.removed_at is distinct from new.removed_at
    or old.direction is distinct from new.direction)
  execute function private.reconciled_guard_update();

-- ---------------------------------------------------------------------------
-- 3. One bank account's reconciliation writes run one at a time.
-- ---------------------------------------------------------------------------
-- A wait ends after 5 s as lock_not_available (the tools answer unavailable: retry), before the statement timeout
-- would end it as an error the tools keep as a refusal. A key with no company or account fails closed.
create function private.reconcile_lock(p_company uuid, p_bank_account_id text)
returns void
language plpgsql
security definer
set search_path = ''
set lock_timeout = '5s'
as $$
begin
  if p_company is null or p_bank_account_id is null then
    raise exception 'reconcile_lock: no company or account';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('flow.reconcile|' || p_company::text || '|' || p_bank_account_id, 0));
end;
$$;
revoke all on function private.reconcile_lock(uuid, text) from public, anon, authenticated, service_role;

select pg_temp.patch('public.mcp_start_reconciliation(text,text,date,bigint,bigint,boolean)',
  array[$a$  begin
    if p_statement_date > current_date then$a$],
  array[$n$  begin
    -- FLOW-870: the account's other reconciliation writes wait for this one.
    perform private.reconcile_lock(head.o_company, p_bank_account_id);
    if p_statement_date > current_date then$n$]);

select pg_temp.patch('public.mcp_set_reconciliation(text,uuid,text,text)',
  array[$a$    before := private.reconcile_snapshot(head.o_company, r.id);
$a$],
  array[$n$    -- FLOW-870: the account's other reconciliation writes wait for this one; the checks below read after it.
    perform private.reconcile_lock(head.o_company, r.bank_account_id);
    before := private.reconcile_snapshot(head.o_company, r.id);
$n$]);

create or replace function private.undo_reconcile_write(p_company uuid, p_write private.mcp_writes)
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
  -- FLOW-870: the account's other reconciliation writes wait for this one.
  perform private.reconcile_lock(p_company, coalesce(target ->> 'bank_account_id',
    p_write.prior -> 'after' -> 'reconciliation' ->> 'bank_account_id'));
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

revoke all on function private.undo_reconcile_write(uuid, private.mcp_writes) from public, anon, authenticated, service_role;

-- ---------------------------------------------------------------------------
-- 4. A fixed asset is placed in service on or after 1950-01-01.
-- ---------------------------------------------------------------------------
create or replace function private.fa_check(p_company uuid, a public.fixed_assets)
returns void
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if a.placed_in_service > current_date then
    raise exception 'placed_in_service is after today';
  end if;
  -- FLOW-870: one call posts every month due; the floor keeps that to the years a schedule can have.
  if a.placed_in_service < date '1950-01-01' then
    raise exception 'placed_in_service is before 1950';
  end if;
  if a.project_id is not null
    and not exists (select 1 from public.projects p where p.company_id = p_company and p.id = a.project_id)
  then
    raise exception 'project not found';
  end if;
  if a.land_minor + a.salvage_minor >= a.cost_basis_minor then
    raise exception 'land and salvage must be below the cost basis';
  end if;
  if a.salvage_minor > 0 and a.asset_class <> 'straight_line' then
    raise exception 'salvage is only for straight_line';
  end if;
  if a.prior_through is not null and a.prior_through > current_date then
    raise exception 'prior_through is after today';
  end if;
  if a.prior_through is not null and a.prior_through < a.placed_in_service then
    raise exception 'prior_through is before placed_in_service';
  end if;
  if a.prior_depreciation_minor > a.cost_basis_minor - a.land_minor - a.salvage_minor then
    raise exception 'prior depreciation is above the depreciable basis';
  end if;
  if a.disposed_on is not null and (a.disposed_on < a.placed_in_service or a.disposed_on > current_date) then
    raise exception 'disposed_on must be between placed_in_service and today';
  end if;
  if a.disposed_on is not null and a.prior_through is not null and a.prior_through > a.disposed_on then
    raise exception 'prior_through is after disposed_on';
  end if;
end;
$$;

revoke all on function private.fa_check(uuid, public.fixed_assets) from public, anon, authenticated;

select pg_temp.patch('private.mcp_refused(text)',
  array[$a$        'placed_in_service is after today',
$a$],
  array[$n$        'placed_in_service is after today',
        'placed_in_service is before 1950',
$n$]);

-- ---------------------------------------------------------------------------
-- 5. A loan review confirm holds the loan's lines while it reads and clears them.
-- ---------------------------------------------------------------------------
select pg_temp.patch('private.confirm_loan_review(uuid,boolean)',
  array[$a$    raise exception 'forbidden' using errcode = '42501';
  end if;

  begin
$a$],
  array[$n$    raise exception 'forbidden' using errcode = '42501';
  end if;

  -- FLOW-870: a sync that changes one of the loan's lines waits until the confirm has read and cleared its parts.
  if not p_dry_run then
    perform 1 from public.transactions t
    where t.company_id = cid
      and t.id in (select s.transaction_id from private.loan_parts s where s.company_id = cid and s.loan_id = p_loan_id)
    order by t.id
    for no key update of t;
  end if;

  begin
$n$]);

-- The confirm's wait for the loan's lines ends after 5 s too (lock_not_available, not the statement timeout).
alter function private.confirm_loan_review(uuid, boolean) set lock_timeout = '5s';

drop function pg_temp.patch(text, text[], text[]);

commit;
