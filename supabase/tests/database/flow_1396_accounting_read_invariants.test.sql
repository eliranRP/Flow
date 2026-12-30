-- FLOW-1396 invariants the acceptance file and the later page checks leave open: a paged or
-- uncleared-only reconciliation keeps the statement's cleared totals, a company header on a day
-- whose only line is dated by doc_date still follows the dashboard, and a negative history offset
-- is read as 0. Invented data, @example.com only.

begin;

select plan(11);

select tests.create_supabase_user('f1396i_owner', 'owner1396i@example.com');

create temp table f1396i (label text primary key, id uuid);
grant all on f1396i to authenticated, service_role;
create or replace function pg_temp.id(p_label text)
returns uuid language sql set search_path = '' as $$ select id from pg_temp.f1396i where label = p_label; $$;
grant execute on function pg_temp.id(text) to authenticated, service_role;

create or replace function pg_temp.mcp(p_sql text)
returns jsonb
language plpgsql
set search_path = ''
as $$
declare
  uid uuid := tests.get_supabase_uid('f1396i_owner');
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

create or replace function pg_temp.summary(p_json jsonb)
returns text
language sql
immutable
set search_path = ''
as $$
  select (p_json ->> 'cleared_count') || ':' || (p_json ->> 'cleared_minor') || ':' || (p_json ->> 'difference_minor');
$$;
grant execute on function pg_temp.summary(jsonb) to authenticated, service_role;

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

select tests.authenticate_as('f1396i_owner');
select public.create_company('Example Invariant Reads Co', true);
select public.upsert_project(null, 'Example Maple Ave', null, null, null);
select public.upsert_project(null, 'Example Birch St', null, null, null);
reset role;
insert into f1396i (label, id) select 'maple', id from public.projects where name = 'Example Maple Ave';
insert into f1396i (label, id) select 'company', id from public.companies where name = 'Example Invariant Reads Co';
select public.store_mcp_credential(
  tests.get_supabase_uid('f1396i_owner'), 'hash-f1396i-write-1', array['read','write'], now() + interval '90 days', 'pepper-1'
);
insert into f1396i (label, id) select 'write', id from private.mcp_credentials where token_hash = 'hash-f1396i-write-1';

insert into public.transactions (
  company_id, direction, doc_kind, line_status, amount_gross, amount_net, amount_original, vat_amount,
  vat_status, doc_date, cash_date, currency, source, external_id, idempotency_key, description, provider_meta
)
select pg_temp.id('company'), v.dir::public.txn_direction, 'receipt', 'posted', v.amt, v.amt, abs(v.amt), 0, 'unknown',
  v.d, v.d, 'USD', 'mercury', v.k, 'f1396i:' || v.k, v.descr, jsonb_build_object('account_id', 'acct-1')
from (values
  ('income', 300000::bigint, date '2026-03-05', 'm-rent', 'Example rent'),
  ('expense', -50000::bigint, date '2026-03-20', 'm-fee', 'Example fee')
) v(dir, amt, d, k, descr);
insert into f1396i (label, id) select replace(idempotency_key, 'f1396i:', ''), id from public.transactions
where idempotency_key in ('f1396i:m-rent', 'f1396i:m-fee');

insert into f1396i (label, id) select 'rec1', (pg_temp.mcp(
  'select public.mcp_start_reconciliation(''f1396i-s1'', ''acct-1'', ''2026-03-31'', 350000, 100000)') -> 'data' ->> 'reconciliation_id')::uuid;

-- 1-4. The statement's totals stay the same when the lines are a page or only the uncleared ones.
select is(pg_temp.summary(pg_temp.mcp(format('select public.mcp_get_reconciliation(%L::uuid)', pg_temp.id('rec1')))),
  '2:250000:0', 'the plain answer counts both cleared lines');
select is(pg_temp.summary(pg_temp.mcp(format('select public.mcp_get_reconciliation(%L::uuid, 1, 0, false)', pg_temp.id('rec1')))),
  pg_temp.summary(pg_temp.mcp(format('select public.mcp_get_reconciliation(%L::uuid)', pg_temp.id('rec1')))),
  'a page of one line keeps those totals');
select is(jsonb_array_length(pg_temp.mcp(format('select public.mcp_get_reconciliation(%L::uuid, 1, 0, false)', pg_temp.id('rec1'))) -> 'lines'),
  1, 'and lists only that page');
select pg_temp.mcp(format('select public.mcp_clear_reconciliation_lines(%L, %L::uuid, array[%L::uuid], false)',
  'f1396i-c1', pg_temp.id('rec1'), pg_temp.id('m-fee')));
select is(pg_temp.summary(pg_temp.mcp(format('select public.mcp_get_reconciliation(%L::uuid, 2000, 0, true)', pg_temp.id('rec1')))),
  pg_temp.summary(pg_temp.mcp(format('select public.mcp_get_reconciliation(%L::uuid)', pg_temp.id('rec1')))),
  'uncleared_only keeps the totals of the lines still on the statement');
select is(jsonb_array_length(pg_temp.mcp(format('select public.mcp_get_reconciliation(%L::uuid, 2000, 0, true)', pg_temp.id('rec1'))) -> 'lines'),
  1, 'and lists only the line taken off');
select is(pg_temp.summary(pg_temp.mcp(format('select public.mcp_get_reconciliation(%L::uuid)', pg_temp.id('rec1')))),
  '1:300000:50000', 'after the fee is taken off, one line stays cleared');

-- 5-6. A negative history offset is the first page.
update public.transactions set description = 'Example rent, March' where id = pg_temp.id('m-rent');
update public.transactions set description = 'Example rent, March, paid' where id = pg_temp.id('m-rent');
select is(
  (select jsonb_agg(e ->> 'id') from jsonb_array_elements(
     pg_temp.mcp(format('select public.mcp_record_history(%L::uuid, 10, false, -3)', pg_temp.id('m-rent'))) -> 'entries') e),
  (select jsonb_agg(e ->> 'id') from jsonb_array_elements(
     pg_temp.mcp(format('select public.mcp_record_history(%L::uuid, 10, false, 0)', pg_temp.id('m-rent'))) -> 'entries') e),
  'a negative history offset is read as 0');
select is(
  pg_temp.mcp(format('select public.mcp_record_history(%L::uuid, 10, true, -3)', pg_temp.id('m-rent'))) -> 'entries' -> 0 ->> 'id',
  pg_temp.mcp(format('select public.mcp_record_history(%L::uuid, 10, true, 0)', pg_temp.id('m-rent'))) -> 'entries' -> 0 ->> 'id',
  'and so is a negative newest-first offset');

-- 7-9. A line dated today by doc_date, cashed yesterday, still makes the header follow the dashboard.
select is(pg_temp.header_names(date '2020-01-01'), pg_temp.dashboard_names(date '2020-01-01'),
  'on a quiet day the header keeps the dashboard''s name order');
select tests.fixture_line(pg_temp.id('company'), 'f1396i:today-doc', 900000, 'income', pg_temp.id('maple'),
  tests.fixture_category(pg_temp.id('company'), 'Example Rent', 'income'), current_date, 'ILS');
update public.transactions set cash_date = current_date - 1 where idempotency_key = 'f1396i:today-doc';
select is(pg_temp.header_names(current_date), pg_temp.dashboard_names(current_date),
  'a line whose doc_date is today still puts the header in the dashboard''s order');
select is(jsonb_array_length(pg_temp.header_names(current_date)),
  (select count(*)::integer from public.projects where company_id = pg_temp.id('company')),
  'and the header still lists every project');

select * from finish();
rollback;
