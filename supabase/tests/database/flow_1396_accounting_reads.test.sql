-- FLOW-1396: the accounting reads read only what one answer needs, and every answer keeps its shape.
-- get_reconciliation pages its lines (limit, offset, uncleared_only); get_record_history answers newest
-- first and pages; get_general_ledger takes a page of up to 5001 lines (the export's one read);
-- list_fixed_assets decides the status before it builds a summary; get_fixed_asset can leave its months
-- out or keep the planned ones; mcp_company_header names the company and its projects.
-- Invented data, @example.com only.

begin;

select plan(32);

select tests.create_supabase_user('f1396_owner', 'owner1396@example.com');

create temp table f1396 (label text primary key, id uuid);
grant all on f1396 to authenticated, service_role;
create or replace function pg_temp.id(p_label text)
returns uuid language sql set search_path = '' as $$ select id from pg_temp.f1396 where label = p_label; $$;
grant execute on function pg_temp.id(text) to authenticated, service_role;

create or replace function pg_temp.mcp(p_sql text)
returns jsonb
language plpgsql
set search_path = ''
as $$
declare
  uid uuid := tests.get_supabase_uid('f1396_owner');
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

-- The first of the month p_months before this one.
create or replace function pg_temp.m(p_months integer)
returns date
language sql
set search_path = ''
as $$ select (date_trunc('month', current_date) - make_interval(months => p_months))::date; $$;
grant execute on function pg_temp.m(integer) to authenticated, service_role;

-- The asset ids of list_fixed_assets (a status, or null for all), those whose own status is p_only (or all).
create or replace function pg_temp.assets(p_status text, p_only text)
returns jsonb
language sql
set search_path = ''
as $$
  select coalesce(jsonb_agg(a ->> 'asset_id' order by a ->> 'asset_id'), '[]'::jsonb)
  from jsonb_array_elements(pg_temp.mcp(format('select public.mcp_list_fixed_assets(%L)', p_status)) -> 'assets') a
  where p_only is null or a ->> 'status' = p_only;
$$;
grant execute on function pg_temp.assets(text, text) to authenticated, service_role;

select tests.authenticate_as('f1396_owner');
select public.create_company('Example Reads Co', true);
select public.upsert_project(null, 'Example Maple Ave', null, null, null);
select public.upsert_project(null, 'Example Birch St', null, null, null);
reset role;
insert into f1396 (label, id) select 'maple', id from public.projects where name = 'Example Maple Ave';
insert into f1396 (label, id) select 'company', id from public.companies where name = 'Example Reads Co';
select public.store_mcp_credential(
  tests.get_supabase_uid('f1396_owner'), 'hash-f1396-write-1', array['read','write'], now() + interval '90 days', 'pepper-1'
);
insert into f1396 (label, id) select 'write', id from private.mcp_credentials where token_hash = 'hash-f1396-write-1';

-- Account acct-big: 2001 bank lines in March. Account acct-1: two lines.
insert into public.transactions (
  company_id, direction, doc_kind, line_status, amount_gross, amount_net, amount_original, vat_amount,
  vat_status, doc_date, cash_date, currency, source, external_id, idempotency_key, description, provider_meta
)
select pg_temp.id('company'), 'expense', 'receipt', 'posted', -100, -100, 100, 0, 'unknown',
  date '2026-03-01' + (i % 28), date '2026-03-01' + (i % 28), 'USD', 'mercury', 'big-' || i, 'f1396:big-' || i,
  'Example fee ' || i, jsonb_build_object('account_id', 'acct-big')
from generate_series(1, 2001) i;
insert into public.transactions (
  company_id, direction, doc_kind, line_status, amount_gross, amount_net, amount_original, vat_amount,
  vat_status, doc_date, cash_date, currency, source, external_id, idempotency_key, description, provider_meta
)
select pg_temp.id('company'), v.dir::public.txn_direction, 'receipt', 'posted', v.amt, v.amt, abs(v.amt), 0, 'unknown',
  v.d, v.d, 'USD', 'mercury', v.k, 'f1396:' || v.k, v.descr, jsonb_build_object('account_id', 'acct-1')
from (values
  ('income', 300000::bigint, date '2026-03-05', 'm-rent', 'Example rent'),
  ('expense', -50000::bigint, date '2026-03-20', 'm-fee', 'Example fee')
) v(dir, amt, d, k, descr);
insert into f1396 (label, id) select replace(idempotency_key, 'f1396:', ''), id from public.transactions
where idempotency_key in ('f1396:m-rent', 'f1396:m-fee');

-- 1-5. get_reconciliation pages its lines.
insert into f1396 (label, id) select 'rec_big', (pg_temp.mcp(
  'select public.mcp_start_reconciliation(''f1396-s1'', ''acct-big'', ''2026-03-31'', 0, 0, false)') -> 'data' ->> 'reconciliation_id')::uuid;
select is(jsonb_array_length(pg_temp.mcp(format('select public.mcp_get_reconciliation(%L::uuid, 100)', pg_temp.id('rec_big'))) -> 'lines'),
  100, 'a limit of 100 returns 100 lines');
select is(pg_temp.mcp(format('select public.mcp_get_reconciliation(%L::uuid, 100)', pg_temp.id('rec_big'))) ->> 'lines_truncated',
  'true', 'and says more follow');
select is(jsonb_array_length(pg_temp.mcp(format('select public.mcp_get_reconciliation(%L::uuid, 100, 1950)', pg_temp.id('rec_big'))) -> 'lines'),
  51, 'the last page holds what is left');
select is(pg_temp.mcp(format('select public.mcp_get_reconciliation(%L::uuid, 100, 1950)', pg_temp.id('rec_big'))) ->> 'lines_truncated',
  'false', 'and says it is the last');
select is(
  pg_temp.mcp(format('select public.mcp_get_reconciliation(%L::uuid)', pg_temp.id('rec_big'))) -> 'lines' -> 999 ->> 'transaction_id',
  pg_temp.mcp(format('select public.mcp_get_reconciliation(%L::uuid, 1, 999)', pg_temp.id('rec_big'))) -> 'lines' -> 0 ->> 'transaction_id',
  'a page starts where the plain answer has that line');

-- 6-9. uncleared_only leaves out what the statement cleared.
insert into f1396 (label, id) select 'rec1', (pg_temp.mcp(
  'select public.mcp_start_reconciliation(''f1396-s2'', ''acct-1'', ''2026-03-31'', 350000, 100000)') -> 'data' ->> 'reconciliation_id')::uuid;
select is(jsonb_array_length(pg_temp.mcp(format('select public.mcp_get_reconciliation(%L::uuid)', pg_temp.id('rec1'))) -> 'lines'),
  2, 'the plain answer lists both lines');
select is(jsonb_array_length(pg_temp.mcp(format('select public.mcp_get_reconciliation(%L::uuid, 2000, 0, true)', pg_temp.id('rec1'))) -> 'lines'),
  0, 'uncleared_only lists none while both are cleared');
select pg_temp.mcp(format('select public.mcp_clear_reconciliation_lines(%L, %L::uuid, array[%L::uuid], false)',
  'f1396-c1', pg_temp.id('rec1'), pg_temp.id('m-fee')));
select is(
  pg_temp.mcp(format('select public.mcp_get_reconciliation(%L::uuid, 2000, 0, true)', pg_temp.id('rec1'))) -> 'lines' -> 0 ->> 'transaction_id',
  pg_temp.id('m-fee')::text, 'then only the line taken off the statement');
select is(jsonb_array_length(pg_temp.mcp(format('select public.mcp_get_reconciliation(%L::uuid)', pg_temp.id('rec1'))) -> 'lines'),
  2, 'and the plain answer still lists both');

-- 10-14. get_record_history: newest first, and a page.
update public.transactions set description = 'Example rent, March' where id = pg_temp.id('m-rent');
update public.transactions set description = 'Example rent, March, paid' where id = pg_temp.id('m-rent');
select ok(jsonb_array_length(pg_temp.mcp(format('select public.mcp_record_history(%L::uuid)', pg_temp.id('m-rent'))) -> 'entries') >= 3,
  'a line with an insert and two changes has at least three entries');
select is(
  pg_temp.mcp(format('select public.mcp_record_history(%L::uuid, 1, true)', pg_temp.id('m-rent'))) -> 'entries' -> 0 ->> 'id',
  pg_temp.mcp(format('select public.mcp_record_history(%L::uuid)', pg_temp.id('m-rent'))) -> 'entries' -> -1 ->> 'id',
  'newest_first with a limit of 1 is the last of the oldest-first answer');
select is(
  pg_temp.mcp(format('select public.mcp_record_history(%L::uuid, 1, true, 1)', pg_temp.id('m-rent'))) -> 'entries' -> 0 ->> 'id',
  pg_temp.mcp(format('select public.mcp_record_history(%L::uuid)', pg_temp.id('m-rent'))) -> 'entries' -> -2 ->> 'id',
  'and an offset of 1 is the one before');
select is(
  (select jsonb_agg(e ->> 'id' order by i desc)
   from jsonb_array_elements(pg_temp.mcp(format('select public.mcp_record_history(%L::uuid)', pg_temp.id('m-rent'))) -> 'entries') with ordinality t(e, i)),
  (select jsonb_agg(e ->> 'id' order by i)
   from jsonb_array_elements(pg_temp.mcp(format('select public.mcp_record_history(%L::uuid, 200, true)', pg_temp.id('m-rent'))) -> 'entries') with ordinality t(e, i)),
  'newest first is the oldest-first answer turned round');
select is(pg_temp.mcp(format('select public.mcp_record_history(%L::uuid, 1, true)', pg_temp.id('m-rent'))) ->> 'truncated',
  'true', 'and a full page says truncated, as before');

-- 15-24. Fixed assets: the status filter, the months, and the ledger page.
insert into f1396 (label, id) select 'van', (pg_temp.mcp(format(
  'select public.mcp_create_fixed_asset(%L, %L, %L, %L::date, %s)', 'f1396-van', 'Example van', 'macrs_5', pg_temp.m(26) + 9, 10000000))
  -> 'data' ->> 'asset_id')::uuid;
insert into f1396 (label, id) select 'tool', (pg_temp.mcp(format(
  'select public.mcp_create_fixed_asset(%L, %L, %L, %L::date, %s)', 'f1396-tool', 'Example tool', 'macrs_3', current_date, 100000))
  -> 'data' ->> 'asset_id')::uuid;
select is(pg_temp.mcp(format('select public.mcp_dispose_fixed_asset(%L, %L::uuid, %L::date, %L, null)',
  'f1396-van-sold', pg_temp.id('van'), pg_temp.m(1) + 14, 'sold')) ->> 'ok', 'true', 'a van is sold');
select is(pg_temp.assets('disposed', null), jsonb_build_array(pg_temp.id('van')::text), 'the disposed filter lists the van');
select is(pg_temp.assets('disposed', null), pg_temp.assets(null, 'disposed'), 'as the unfiltered list says it is disposed');
select is(pg_temp.assets('active', null), pg_temp.assets(null, 'active'), 'the active filter lists the assets whose status is active');
select is(pg_temp.assets('fully_depreciated', null), pg_temp.assets(null, 'fully_depreciated'), 'and the fully_depreciated one the same');
select is(jsonb_array_length(pg_temp.assets(null, null)), 2, 'a list without a filter has both assets');

select ok(jsonb_array_length(pg_temp.mcp(format('select public.mcp_get_fixed_asset(%L::uuid)', pg_temp.id('van'))) -> 'rows') > 0,
  'get_fixed_asset lists every month by default');
select is(pg_temp.mcp(format('select public.mcp_get_fixed_asset(%L::uuid, %L)', pg_temp.id('van'), 'none')) ? 'rows', false,
  'rows none leaves them out');
select is(
  (select count(*)::integer from jsonb_array_elements(pg_temp.mcp(format('select public.mcp_get_fixed_asset(%L::uuid, %L)', pg_temp.id('tool'), 'planned')) -> 'rows') r
   where r ->> 'state' = 'planned'),
  (select count(*)::integer from jsonb_array_elements(pg_temp.mcp(format('select public.mcp_get_fixed_asset(%L::uuid)', pg_temp.id('tool'))) -> 'rows') r
   where r ->> 'state' = 'planned'),
  'rows planned keeps the planned months');
select is(jsonb_array_length(pg_temp.mcp(format('select public.mcp_get_fixed_asset(%L::uuid, %L)', pg_temp.id('tool'), 'planned')) -> 'rows'),
  (select count(*)::integer from jsonb_array_elements(pg_temp.mcp(format('select public.mcp_get_fixed_asset(%L::uuid)', pg_temp.id('tool'))) -> 'rows') r
   where r ->> 'state' = 'planned'),
  'and nothing else');
select is(pg_temp.mcp(format('select public.mcp_get_fixed_asset(%L::uuid, %L)', gen_random_uuid(), 'Sweep text')), null::jsonb,
  'an asset that is not the caller''s answers null before the rows value is checked (cross_company_sweep)');
select throws_ok(format('select pg_temp.mcp(%L)', format('select public.mcp_get_fixed_asset(%L::uuid, %L)', pg_temp.id('van'), 'Sweep text')),
  'P0001', 'validation', 'an unknown rows value on the caller''s own asset is refused');

-- 25. The general ledger takes a page of up to 5001 lines.
select is(
  pg_temp.mcp(format('select public.mcp_general_ledger(%L::date, %L::date, %L::uuid, null, null, 9999, 0)',
    pg_temp.m(30), current_date, (select accum_account_id from public.fixed_assets where id = pg_temp.id('van')))) ->> 'limit',
  '5001', 'a ledger page is at most 5001 lines');

-- 26. The company header.
select is(pg_temp.mcp('select public.mcp_company_header()') ->> 'name', 'Example Reads Co', 'the company header names the company');

-- 27-29. Its projects are all of them, in the dashboard's order: by name on a day with no line, and as the
-- dashboard has them on a day with one.
create or replace function pg_temp.header_names(p_day date)
returns jsonb language sql set search_path = '' as $$
  select coalesce(jsonb_agg(p ->> 'name'), '[]'::jsonb)
  from jsonb_array_elements(pg_temp.mcp(format('select public.mcp_company_header(%L::date)', p_day)) -> 'projects') p;
$$;
grant execute on function pg_temp.header_names(date) to authenticated, service_role;
create or replace function pg_temp.dashboard_names(p_day date)
returns jsonb language sql set search_path = '' as $$
  select coalesce(jsonb_agg(p ->> 'name'), '[]'::jsonb)
  from jsonb_array_elements(pg_temp.mcp(format('select public.get_dashboard(%L::date, %L::date, null)', p_day, p_day)) -> 'projects') p;
$$;
grant execute on function pg_temp.dashboard_names(date) to authenticated, service_role;
select is(jsonb_array_length(pg_temp.header_names(date '2020-01-01')),
  (select count(*)::integer from public.projects where company_id = pg_temp.id('company')), 'the header lists every project');
select is(pg_temp.header_names(date '2020-01-01'), pg_temp.dashboard_names(date '2020-01-01'),
  'in the dashboard''s order on a day with no line (Birch before Maple)');
-- Income in the base currency (ILS) on Maple today puts Maple first in the dashboard, against the name order.
select tests.fixture_line(pg_temp.id('company'), 'f1396:today-1', 900000, 'income', pg_temp.id('maple'),
  tests.fixture_category(pg_temp.id('company'), 'Example Rent', 'income'), current_date, 'ILS');
select is(pg_temp.header_names(current_date)->>0, 'Example Maple Ave', 'a project with income today comes first');
select is(pg_temp.header_names(current_date), pg_temp.dashboard_names(current_date),
  'and in the dashboard''s order on a day with a line');

select * from finish();

rollback;
