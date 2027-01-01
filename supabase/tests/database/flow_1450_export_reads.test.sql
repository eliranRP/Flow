-- FLOW-1450: the report export's reads answer as the reads they replace. mcp_export_journal gives what the
-- file takes from mcp_journal, in its order, and refuses a file of more rows than it holds (a heading and
-- the legs of each entry); mcp_general_ledger with export leaves out only each line's ids; and
-- mcp_company_header without an order gives the same name and projects, by name. Invented data, @example.com only.

begin;

select plan(16);

select tests.create_supabase_user('f1450_owner', 'owner1450@example.com');
select tests.create_supabase_user('f1450_other', 'other1450@example.com');

create temp table f1450 (label text primary key, id uuid);
grant all on f1450 to authenticated, service_role;
create or replace function pg_temp.id(p_label text)
returns uuid language sql set search_path = '' as $$ select id from pg_temp.f1450 where label = p_label; $$;
grant execute on function pg_temp.id(text) to authenticated, service_role;

create or replace function pg_temp.mcp(p_sql text)
returns jsonb
language plpgsql
set search_path = ''
as $$
declare
  uid uuid := tests.get_supabase_uid('f1450_owner');
  result jsonb;
begin
  perform set_config('role', 'authenticated', true);
  perform set_config('request.jwt.claim.sub', uid::text, true);
  perform set_config('request.jwt.claim.role', 'authenticated', true);
  perform set_config('request.jwt.claims',
    json_build_object('sub', uid, 'role', 'authenticated', 'aal', 'aal1', 'mcp_tid', pg_temp.id('write'))::text, true);
  execute p_sql into result;
  reset role;
  perform set_config('request.jwt.claims', '', true);
  perform set_config('request.jwt.claim.sub', '', true);
  return result;
end;
$$;
grant execute on function pg_temp.mcp(text) to authenticated, service_role;

select tests.authenticate_as('f1450_owner');
select public.create_company('Example Export Co', true);
select public.upsert_project(null, 'Example Birch St', null, null, null);
select public.upsert_project(null, 'Example Maple Ave', null, null, null);
reset role;
insert into f1450 (label, id) select 'company', id from public.companies where name = 'Example Export Co';
insert into f1450 (label, id) select 'birch', id from public.projects where name = 'Example Birch St';
insert into f1450 (label, id) select 'maple', id from public.projects where name = 'Example Maple Ave';
select public.store_mcp_credential(
  tests.get_supabase_uid('f1450_owner'), 'hash-f1450-write-1', array['read','write'], now() + interval '90 days', 'pepper-1'
);
insert into f1450 (label, id) select 'write', id from private.mcp_credentials where token_hash = 'hash-f1450-write-1';

insert into public.categories (company_id, name, kind, sort_order)
values (pg_temp.id('company'), 'Example rent', 'income', 900), (pg_temp.id('company'), 'Example repairs', 'expense', 901);

-- Bank lines in two currencies and two projects, one of them before the period, and one dated today on the
-- second project by name, so the dashboard's order is not the name order.
insert into public.transactions (
  company_id, direction, doc_kind, line_status, amount_gross, amount_net, amount_original, vat_amount,
  vat_status, doc_date, cash_date, currency, source, idempotency_key, description, category_id, project_id,
  pnl_role, user_assigned
)
select pg_temp.id('company'), v.direction::public.txn_direction, 'receipt', 'posted', v.amt, v.amt, abs(v.amt), 0, 'unknown',
  v.d, v.d, v.cur, 'manual', v.k, v.descr,
  (select c.id from public.categories c where c.company_id = pg_temp.id('company') and c.name = v.cat),
  pg_temp.id(v.project), 'project', true
from (values
  ('income', 100000::bigint, date '2025-12-03', 'USD', 'f1450:old', 'Example old rent', 'Example rent', 'birch'),
  ('income', 250000::bigint, date '2026-02-03', 'USD', 'f1450:rent', 'Example tenant rent', 'Example rent', 'birch'),
  ('expense', -40000::bigint, date '2026-02-10', 'USD', 'f1450:repair', 'Example plumber', 'Example repairs', 'maple'),
  ('expense', -5000::bigint, date '2026-02-10', 'EUR', 'f1450:eur', 'Example locksmith', 'Example repairs', 'birch'),
  ('income', 900000::bigint, current_date, 'ILS', 'f1450:today', 'Example rent today', 'Example rent', 'maple')
) v(direction, amt, d, cur, k, descr, cat, project);

-- A journal entry with a reference (a building's monthly depreciation).
select is(
  pg_temp.mcp(format('select public.mcp_create_fixed_asset(%L, %L, %L, %L::date, %s, %L::uuid, 0, 0, null, null, 0, null, %L)',
    'f1450-house', 'Example Birch St building', 'residential_rental', '2026-01-15', 27500000, pg_temp.id('birch'), 'USD')) ->> 'ok',
  'true', 'a building that depreciates monthly');

-- What the file takes from mcp_journal's answer.
create or replace function pg_temp.file_entries(p_journal jsonb)
returns jsonb
language sql
set search_path = ''
as $$
  select coalesce(jsonb_agg(jsonb_build_object('date', e.v -> 'date', 'currency', e.v -> 'currency',
      'description', e.v -> 'description', 'reference', e.v -> 'reference',
      'legs', (select jsonb_agg(jsonb_build_object('account_name', g.v -> 'account_name',
          'debit_minor', g.v -> 'debit_minor', 'credit_minor', g.v -> 'credit_minor') order by g.i)
        from jsonb_array_elements(e.v -> 'legs') with ordinality g(v, i))) order by e.i), '[]'::jsonb)
  from jsonb_array_elements(p_journal -> 'entries') with ordinality e(v, i);
$$;

create temp table jr as
select pg_temp.mcp('select public.mcp_journal(''2026-01-01'', current_date, null, 200, 0)') as old,
  pg_temp.mcp('select public.mcp_export_journal(''2026-01-01'', current_date)') as new;
select cmp_ok(jsonb_array_length((select old -> 'entries' from jr)), '>', 4, 'the journal has bank lines and journal entries');
select is((select old ->> 'has_more' from jr), 'false', 'all on one page of the old read');
select ok(
  exists (select 1 from jr, jsonb_array_elements(new -> 'entries') e where e ->> 'reference' is not null),
  'with a reference among them');
select is((select new -> 'entries' from jr), pg_temp.file_entries((select old from jr)),
  'mcp_export_journal gives what the file takes from mcp_journal, in its order');
select is(
  pg_temp.mcp(format('select public.mcp_export_journal(''2026-01-01'', current_date, %L::uuid)', pg_temp.id('maple'))) -> 'entries',
  pg_temp.file_entries(pg_temp.mcp(format('select public.mcp_journal(''2026-01-01'', current_date, %L::uuid, 200, 0)', pg_temp.id('maple')))),
  'and for one project');

-- The file's rows: a heading and the legs of each entry.
create temp table n as
select (select count(*) + sum(jsonb_array_length(e -> 'legs')) from jr, jsonb_array_elements(old -> 'entries') e)::integer as rows;
select is(
  pg_temp.mcp(format('select public.mcp_export_journal(''2026-01-01'', current_date, null, %s)', (select rows from n))) -> 'entries',
  (select new -> 'entries' from jr), 'a file of exactly the limit is answered whole');
select is(
  pg_temp.mcp(format('select public.mcp_export_journal(''2026-01-01'', current_date, null, %s)', (select rows - 1 from n))),
  '{"too_long": true}'::jsonb, 'one row more than the limit is too long, and nothing else is sent');
select is(
  pg_temp.mcp('select public.mcp_export_journal(''2026-01-01'', current_date, null, 2)'),
  '{"too_long": true}'::jsonb, 'so is a period with more entries than the limit can hold');

-- The general ledger's lines.
insert into f1450 (label, id)
select 'bank', (a ->> 'account_id')::uuid
from jsonb_array_elements(pg_temp.mcp('select public.mcp_general_ledger(''2026-01-01'', current_date)') -> 'accounts') a
where a ->> 'currency' = 'USD' and (a ->> 'lines')::integer > 1
  and exists (select 1 from public.accounts x where x.id = (a ->> 'account_id')::uuid and x.is_bank)
limit 1;
create temp table gl as
select pg_temp.mcp(format('select public.mcp_general_ledger(''2026-01-01'', current_date, %L::uuid, null, null, 5001, 0)', pg_temp.id('bank'))) as tool,
  pg_temp.mcp(format('select public.mcp_general_ledger(''2026-01-01'', current_date, %L::uuid, null, null, 5001, 0, true)', pg_temp.id('bank'))) as export;
select ok(
  (select bool_and(l ? 'transaction_id' and l ? 'project_id') from gl, jsonb_array_elements(tool -> 'lines') l),
  'get_general_ledger''s lines keep transaction_id and project_id');
select is(
  (select export from gl),
  (select jsonb_set(tool, '{lines}', (
      select jsonb_agg(e.v - 'transaction_id' - 'project_id' order by e.i)
      from jsonb_array_elements(tool -> 'lines') with ordinality e(v, i))) from gl),
  'the export''s answer is the same less those two fields');
select ok((select jsonb_array_length(export -> 'opening') > 0 and jsonb_array_length(export -> 'lines') > 1 from gl),
  'for an account with an opening balance and lines');

-- The company header.
select is(
  pg_temp.mcp('select public.mcp_company_header(current_date)') -> 'projects' -> 0 ->> 'name',
  'Example Maple Ave', 'on a day with a line the P&L''s order is still the dashboard''s');
select is(
  pg_temp.mcp('select public.mcp_company_header(current_date, false)'),
  jsonb_build_object('name', 'Example Export Co', 'projects', jsonb_build_array(
    jsonb_build_object('id', pg_temp.id('birch'), 'name', 'Example Birch St'),
    jsonb_build_object('id', pg_temp.id('maple'), 'name', 'Example Maple Ave'))),
  'without an order, the same name and projects by name');

-- Another company reads none of it.
select tests.authenticate_as('f1450_other');
select public.create_company('Example Bystander Co', true);
select is(public.mcp_export_journal('2026-01-01', current_date), '{"entries": []}'::jsonb,
  'another company reads none of the journal');
select throws_ok(
  format('select public.mcp_export_journal(''2026-01-01'', current_date, %L::uuid)', pg_temp.id('birch')),
  'P0002', 'project not found', 'nor by the owner''s project');

select * from finish();
rollback;
