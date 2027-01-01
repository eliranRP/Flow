-- FLOW-1450. The report export reads each file in as few reads as it needs. Speed only: every file and every
-- tool answer is as it was.
--
-- 1. public.mcp_export_journal(from, to, project, max_rows): the journal export's one read. It carries what the
--    file shows (each entry's date, currency, description, reference and legs' account and amounts), in
--    mcp_journal's order; a file of more than max_rows rows (an entry is its heading and its legs, at most 5000)
--    answers {"too_long": true} and nothing else. get_journal still reads mcp_journal, unchanged.
-- 2. public.mcp_general_ledger(..., export): with export true, one account's lines come without transaction_id
--    and project_id, which the file does not show. The default, which get_general_ledger uses, keeps both.
-- 3. public.mcp_company_header(date, ordered): with ordered false the projects come by name and get_dashboard is
--    not run. The ledger export only looks a name up; the P&L and balance sheet keep the default (ordered).
-- This file is one transaction.

begin;

set local lock_timeout = '5s';

-- ---------------------------------------------------------------------------
-- 1. The journal export's read.
-- ---------------------------------------------------------------------------
create function public.mcp_export_journal(
  p_from date,
  p_to date,
  p_project_id uuid default null,
  p_max_rows integer default 5000
)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  cid uuid := private.report_company(p_project_id);
  max_rows integer := least(greatest(coalesce(p_max_rows, 5000), 0), 5000);
begin
  if p_from is null or p_to is null or p_from > p_to then
    raise exception 'validation';
  end if;
  -- An entry is at least two rows, so max_rows / 2 + 1 entries are enough to know a file is too long. The
  -- legs are grouped once, not looked up entry by entry.
  return (
    with page as (
      select t.id, t.doc_date, t.created_at, coalesce(t.currency, 'ILS') as currency, t.description
      from public.transactions t
      where t.company_id = cid and t.removed_at is null and t.line_status = 'posted'
        and t.doc_date between p_from and p_to
        and exists (
          select 1 from public.legs l
          where l.company_id = cid and l.transaction_id = t.id and not l.draft
            and (p_project_id is null or l.project_id = p_project_id))
      order by t.doc_date, t.created_at, t.id
      limit max_rows / 2 + 1
    ), entry_legs as (
      select l.transaction_id, count(*) as n,
        jsonb_agg(jsonb_build_object('account_name', a.name,
            'debit_minor', greatest(l.amount_minor, 0), 'credit_minor', greatest(-l.amount_minor, 0))
          order by case when l.amount_minor > 0 then 0 else 1 end, l.ordinal, l.id) as legs
      from page p
      join public.legs l on l.company_id = cid and l.transaction_id = p.id and not l.draft
      join public.accounts a on a.id = l.account_id and a.company_id = l.company_id
      group by l.transaction_id
    )
    select case
      when (select count(*) from page) + (select coalesce(sum(e.n), 0) from entry_legs e) > max_rows
        then jsonb_build_object('too_long', true)
      else jsonb_build_object('entries', coalesce((
        select jsonb_agg(jsonb_build_object(
            'date', p.doc_date, 'currency', p.currency, 'description', p.description,
            'reference', j.reference, 'legs', e.legs)
          order by p.doc_date, p.created_at, p.id)
        from page p
        left join entry_legs e on e.transaction_id = p.id
        left join public.journal_entries j on j.transaction_id = p.id), '[]'::jsonb))
    end
  );
end;
$$;
revoke all on function public.mcp_export_journal(date, date, uuid, integer) from public, anon, authenticated, service_role;
grant execute on function public.mcp_export_journal(date, date, uuid, integer) to authenticated;

-- ---------------------------------------------------------------------------
-- 2. The general ledger's lines for the export.
-- ---------------------------------------------------------------------------
create or replace function pg_temp.anchor_count(p_def text, p_anchor text)
returns integer
language sql
immutable
as $$ select (length(p_def) - length(replace(p_def, p_anchor, ''))) / length(p_anchor); $$;

do $gl$
declare
  def text := pg_get_functiondef('public.mcp_general_ledger(date,date,uuid,uuid,text,integer,integer)'::regprocedure);
  args constant text := 'p_offset integer DEFAULT 0)';
  line constant text := 'where o.currency = x.currency), 0))';
begin
  if pg_temp.anchor_count(def, args) <> 1 or pg_temp.anchor_count(def, line) <> 1 then
    raise exception 'mcp_general_ledger is not the expected definition';
  end if;
  def := replace(def, args, 'p_offset integer DEFAULT 0, p_export boolean DEFAULT false)');
  def := replace(def, line, line
    || ' - case when p_export then array[''transaction_id'', ''project_id''] else ''{}''::text[] end');
  -- A new argument is a new signature: the old function goes, so a call without it has one to reach.
  drop function public.mcp_general_ledger(date, date, uuid, uuid, text, integer, integer);
  execute def;
end
$gl$;
revoke all on function public.mcp_general_ledger(date, date, uuid, uuid, text, integer, integer, boolean)
  from public, anon, authenticated, service_role;
grant execute on function public.mcp_general_ledger(date, date, uuid, uuid, text, integer, integer, boolean)
  to authenticated;

-- The helper is session-wide: a later migration in the same session can make its own.
drop function pg_temp.anchor_count(text, text);

-- ---------------------------------------------------------------------------
-- 3. The company header without the dashboard's order.
-- ---------------------------------------------------------------------------
drop function public.mcp_company_header(date);
create function public.mcp_company_header(p_today date default current_date, p_ordered boolean default true)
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
  busy := coalesce(p_ordered, true) and exists (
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
revoke all on function public.mcp_company_header(date, boolean) from public, anon, authenticated, service_role;
grant execute on function public.mcp_company_header(date, boolean) to authenticated;

commit;
