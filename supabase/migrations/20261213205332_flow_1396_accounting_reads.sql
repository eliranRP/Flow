-- FLOW-1396. The accounting reads FLOW-1383 to FLOW-1388 added read only what one answer needs. Every answer
-- keeps its shape; each new argument is optional and its default gives the answer given before.
--
-- 1. public.mcp_get_reconciliation(id, limit, offset, uncleared_only): lines[] by cash date then id, as before
--    (limit default and most 2000, lines_truncated says whether more follow); offset pages on, and
--    uncleared_only leaves out the lines already cleared on this statement.
-- 2. public.mcp_record_history(id, limit, newest_first, offset): newest_first answers the newest entries
--    first; offset pages on. The default is oldest first, as before.
-- 3. public.mcp_general_ledger: the page size cap rises from 500 to 5001, so the ledger export reads one account
--    in one read (the tool's own limit stays 500). The legs are scanned once a call, not once a page.
-- 4. public.mcp_list_fixed_assets: a status filter is decided before an asset's summary is built, so only the
--    assets that are kept pay for one.
-- 5. public.mcp_get_fixed_asset(id, rows): rows all (default, every month), planned (the months not posted
--    yet) or none.
-- 6. public.mcp_company_header(date): the company's name and its projects (id, name), which export_report read
--    from the whole get_dashboard answer.
-- This file is one transaction.

begin;

set local lock_timeout = '5s';

create or replace function pg_temp.anchor_count(p_def text, p_anchor text)
returns integer
language sql
immutable
as $$ select (length(p_def) - length(replace(p_def, p_anchor, ''))) / length(p_anchor); $$;

-- ---------------------------------------------------------------------------
-- 1. get_reconciliation pages its lines.
-- ---------------------------------------------------------------------------
drop function public.mcp_get_reconciliation(uuid);
create function public.mcp_get_reconciliation(
  p_reconciliation_id uuid,
  p_limit integer default 2000,
  p_offset integer default 0,
  p_uncleared_only boolean default false
)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  cid uuid := private.readable_company_id();
  lim integer := least(greatest(coalesce(p_limit, 2000), 1), 2000);
  off integer := greatest(coalesce(p_offset, 0), 0);
begin
  if cid is null then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if not exists (select 1 from public.bank_reconciliations x where x.company_id = cid and x.id = p_reconciliation_id) then
    return null;
  end if;
  return private.reconcile_json(cid, p_reconciliation_id, false) || (
    -- One more than the page tells whether more follow.
    with q as (
      select k.* from private.reconcile_candidates(cid, p_reconciliation_id) k
      where not coalesce(p_uncleared_only, false) or not k.cleared
      order by k.cash_date, k.transaction_id
      offset off limit lim + 1
    ), n as (
      select q.*, row_number() over (order by q.cash_date, q.transaction_id) as i from q
    )
    select jsonb_build_object(
      'lines', coalesce((
        select jsonb_agg(jsonb_build_object('transaction_id', n.transaction_id, 'cash_date', n.cash_date,
            'amount_minor', n.amount_minor, 'description', n.description, 'cleared', n.cleared)
            || case when n.transfer then jsonb_build_object('transfer', true) else '{}'::jsonb end
          order by n.i)
        from n where n.i <= lim), '[]'::jsonb),
      'lines_truncated', exists (select 1 from n where n.i > lim))
  );
end;
$$;
revoke all on function public.mcp_get_reconciliation(uuid, integer, integer, boolean) from public, anon, authenticated, service_role;
grant execute on function public.mcp_get_reconciliation(uuid, integer, integer, boolean) to authenticated;

-- ---------------------------------------------------------------------------
-- 2. get_record_history reaches the newest entries.
-- ---------------------------------------------------------------------------
drop function public.mcp_record_history(uuid, integer);
create function public.mcp_record_history(
  p_transaction_id uuid,
  p_limit integer default 200,
  p_newest_first boolean default false,
  p_offset integer default 0
)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  cid uuid := private.current_company_id();
  lim integer := least(greatest(coalesce(p_limit, 200), 1), 1000);
  off integer := greatest(coalesce(p_offset, 0), 0);
  rows jsonb;
begin
  if cid is null then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if coalesce(p_newest_first, false) then
    select coalesce(jsonb_agg(private.audit_entry(x) order by x.created_at desc, x.id desc), '[]'::jsonb)
    into rows
    from (
      select a.* from public.audit_log a
      where a.company_id = cid
        and (
          a.entity_id = p_transaction_id
          or (coalesce(a.new_values, a.old_values) ? 'transaction_id'
              and coalesce(a.new_values, a.old_values) ->> 'transaction_id' = p_transaction_id::text)
        )
      order by a.created_at desc, a.id desc
      limit lim offset off
    ) x;
  else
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
      limit lim offset off
    ) x;
  end if;
  if jsonb_array_length(rows) = 0 and not exists (
    select 1 from public.transactions t where t.id = p_transaction_id and t.company_id = cid
  ) then
    return null;
  end if;
  return jsonb_build_object('transaction_id', p_transaction_id, 'entries', rows,
    'truncated', jsonb_array_length(rows) >= lim);
end;
$$;
revoke all on function public.mcp_record_history(uuid, integer, boolean, integer) from public, anon, authenticated, service_role;
grant execute on function public.mcp_record_history(uuid, integer, boolean, integer) to authenticated;

-- ---------------------------------------------------------------------------
-- 3. The general ledger's page cap.
-- ---------------------------------------------------------------------------
do $gl$
declare
  def text := pg_get_functiondef('public.mcp_general_ledger(date,date,uuid,uuid,text,integer,integer)'::regprocedure);
  anchor constant text := 'lim integer := least(greatest(coalesce(p_limit, 100), 1), 500);';
begin
  if pg_temp.anchor_count(def, anchor) <> 1 then
    raise exception 'mcp_general_ledger is not the expected definition';
  end if;
  -- Only the ledger export asks for 5001 (the tool's own limit stays 500); the rows stay company-scoped.
  execute replace(def, anchor, 'lim integer := least(greatest(coalesce(p_limit, 100), 1), 5001);');
end
$gl$;

-- ---------------------------------------------------------------------------
-- 4. list_fixed_assets builds a summary only for the assets it keeps.
-- ---------------------------------------------------------------------------
create or replace function public.mcp_list_fixed_assets(p_status text default null, p_project_id uuid default null)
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
  return jsonb_build_object('assets', coalesce((
    select jsonb_agg(j order by j ->> 'placed_in_service', j ->> 'name')
    from (
      select private.fa_json(cid, x.id, false) as j
      from public.fixed_assets x
      where x.company_id = cid and (p_project_id is null or x.project_id = p_project_id)
        -- The status private.fa_json gives: disposed, else fully_depreciated when nothing is left to plan.
        and (p_status is null or p_status = case
          when x.disposed_on is not null then 'disposed'
          when coalesce((
            select sum(d.amount_minor) from public.depreciation_rows d
            where d.company_id = x.company_id and d.asset_id = x.id and d.kind = 'depreciation' and d.entry_id is null
          ), 0) = 0 then 'fully_depreciated'
          else 'active' end)
    ) q
  ), '[]'::jsonb));
end;
$$;

-- ---------------------------------------------------------------------------
-- 5. get_fixed_asset's months.
-- ---------------------------------------------------------------------------
drop function public.mcp_get_fixed_asset(uuid);
create function public.mcp_get_fixed_asset(p_asset_id uuid, p_rows text default 'all')
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  cid uuid := private.readable_company_id();
  show_rows text := coalesce(p_rows, 'all');
  shown jsonb;
begin
  if cid is null then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if show_rows not in ('all', 'planned', 'none') then
    raise exception 'validation';
  end if;
  if not exists (select 1 from public.fixed_assets x where x.company_id = cid and x.id = p_asset_id) then
    return null;
  end if;
  shown := private.fa_json(cid, p_asset_id, show_rows <> 'none');
  if show_rows = 'planned' then
    shown := shown || jsonb_build_object('rows', coalesce((
      select jsonb_agg(e.v order by e.i)
      from jsonb_array_elements(shown -> 'rows') with ordinality e(v, i)
      where e.v ->> 'state' = 'planned'), '[]'::jsonb));
  end if;
  return shown || jsonb_build_object('disposal', private.fa_disposal(cid, p_asset_id));
end;
$$;
revoke all on function public.mcp_get_fixed_asset(uuid, text) from public, anon, authenticated, service_role;
grant execute on function public.mcp_get_fixed_asset(uuid, text) to authenticated;

-- ---------------------------------------------------------------------------
-- 6. The company header for a report file.
-- ---------------------------------------------------------------------------
-- The projects come in the order get_dashboard gives them (company_pnl: base-currency activity in the window
-- today..today, largest first, then name), which export_report uses as the balance sheet's column order. A day
-- with no line dated on it has no activity, so the order is the name; on a day with a line the order is the
-- dashboard's own (its project list is every project of the company).
create function public.mcp_company_header(p_today date default current_date)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  cid uuid := private.readable_company_id();
  busy boolean;
begin
  if cid is null then
    return null;
  end if;
  busy := exists (
    select 1 from public.transactions t
    where t.company_id = cid and (t.doc_date = p_today or t.cash_date = p_today));
  return jsonb_build_object(
    'name', (select c.name from public.companies c where c.id = cid),
    'projects', coalesce(case when busy then (
      select jsonb_agg(jsonb_build_object('id', e.p ->> 'id', 'name', e.p ->> 'name') order by e.i)
      from jsonb_array_elements(public.get_dashboard(p_today, p_today, null) -> 'projects') with ordinality e(p, i)
    ) else (
      select jsonb_agg(jsonb_build_object('id', p.id, 'name', p.name) order by p.name)
      from public.projects p where p.company_id = cid
    ) end, '[]'::jsonb));
end;
$$;
revoke all on function public.mcp_company_header(date) from public, anon, authenticated, service_role;
grant execute on function public.mcp_company_header(date) to authenticated;

-- The helper is session-wide: a later migration in the same session can make its own.
drop function pg_temp.anchor_count(text, text);

commit;
