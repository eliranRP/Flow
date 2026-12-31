-- FLOW-1396 leftovers: the general ledger page can hold more than the old 500-line cap (the export
-- reads 5001), a default page is still 100, rows none still returns a disposed asset's disposal,
-- another company's line history is null, and the company header's projects carry only id and name.
-- Invented data, @example.com only.

begin;

select plan(16);

select tests.create_supabase_user('f1396l_owner', 'owner1396l@example.com');
select tests.create_supabase_user('f1396l_other', 'other1396l@example.com');

create temp table f1396l (label text primary key, id uuid);
grant all on f1396l to authenticated, service_role;
create or replace function pg_temp.id(p_label text)
returns uuid language sql set search_path = '' as $$ select id from pg_temp.f1396l where label = p_label; $$;
grant execute on function pg_temp.id(text) to authenticated, service_role;

create or replace function pg_temp.mcp(p_sql text)
returns jsonb
language plpgsql
set search_path = ''
as $$
declare
  uid uuid := tests.get_supabase_uid('f1396l_owner');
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

insert into f1396l (label, id) values
  ('co', tests.fixture_company('f1396l_owner', 'Example Ledger Page Co')),
  ('co_b', tests.fixture_company('f1396l_other', 'Example Other Ledger Page Co'));
select public.store_mcp_credential(
  tests.get_supabase_uid('f1396l_owner'), 'hash-f1396l-write-1', array['read','write'], now() + interval '90 days', 'pepper-1'
);
insert into f1396l (label, id) select 'write', id from private.mcp_credentials where token_hash = 'hash-f1396l-write-1';
insert into f1396l (label, id)
select 'bank', a.id from public.accounts a where a.company_id = pg_temp.id('co') and a.name = 'Bank/Clearing';
insert into f1396l (label, id) values
  ('maple', tests.fixture_project(pg_temp.id('co'), 'Example Maple Ave')),
  ('fee_cat', tests.fixture_category(pg_temp.id('co'), 'Example fees'));

-- 502 posted bank lines: more than the old page cap of 500, fewer than the new cap of 5001.
select tests.fixture_line(pg_temp.id('co'), 'f1396l:fee-' || i, 100, 'expense', pg_temp.id('maple'),
  pg_temp.id('fee_cat'), date '2026-03-01' + (i % 28), 'USD')
from generate_series(1, 502) i;
insert into f1396l (label, id) select 'fee1', id from public.transactions where idempotency_key = 'f1396l:fee-1';

-- 1-7. The ledger page: default 100, 501 lines (past the old cap), 5001 still the ceiling, and a second page.
select is(
  jsonb_array_length(pg_temp.mcp(format(
    'select public.mcp_general_ledger(%L::date, %L::date, %L::uuid)',
    '2026-03-01', '2026-03-31', pg_temp.id('bank'))) -> 'lines'),
  100, 'the default ledger page is still 100 lines');
select is(
  pg_temp.mcp(format(
    'select public.mcp_general_ledger(%L::date, %L::date, %L::uuid)',
    '2026-03-01', '2026-03-31', pg_temp.id('bank'))) ->> 'has_more',
  'true', 'and says more follow');
select is(
  jsonb_array_length(pg_temp.mcp(format(
    'select public.mcp_general_ledger(%L::date, %L::date, %L::uuid, null, null, 501, 0)',
    '2026-03-01', '2026-03-31', pg_temp.id('bank'))) -> 'lines'),
  501, 'a page of 501 lines is returned: the old cap of 500 no longer cuts it');
select is(
  pg_temp.mcp(format(
    'select public.mcp_general_ledger(%L::date, %L::date, %L::uuid, null, null, 501, 0)',
    '2026-03-01', '2026-03-31', pg_temp.id('bank'))) ->> 'limit',
  '501', 'and the answer names that page size');
select is(
  jsonb_array_length(pg_temp.mcp(format(
    'select public.mcp_general_ledger(%L::date, %L::date, %L::uuid, null, null, 5001, 0)',
    '2026-03-01', '2026-03-31', pg_temp.id('bank'))) -> 'lines'),
  502, 'a page of 5001 holds every line of this account');
select is(
  pg_temp.mcp(format(
    'select public.mcp_general_ledger(%L::date, %L::date, %L::uuid, null, null, 5001, 0)',
    '2026-03-01', '2026-03-31', pg_temp.id('bank'))) ->> 'has_more',
  'false', 'and says it is the last page');
select is(
  jsonb_array_length(pg_temp.mcp(format(
    'select public.mcp_general_ledger(%L::date, %L::date, %L::uuid, null, null, 500, 500)',
    '2026-03-01', '2026-03-31', pg_temp.id('bank'))) -> 'lines'),
  2, 'the page after the first 500 holds the remaining two');

-- 8-10. get_fixed_asset rows none still names the disposal of a sold asset.
insert into f1396l (label, id) select 'van', (pg_temp.mcp(format(
  'select public.mcp_create_fixed_asset(%L, %L, %L, %L::date, %s)',
  'f1396l-van', 'Example page van', 'macrs_5', '2026-01-10', 10000000))
  -> 'data' ->> 'asset_id')::uuid;
select is(pg_temp.mcp(format('select public.mcp_dispose_fixed_asset(%L, %L::uuid, %L::date, %L, null)',
  'f1396l-van-sold', pg_temp.id('van'), '2026-03-15', 'sold')) ->> 'ok', 'true', 'the van is sold');
select is(pg_temp.mcp(format('select public.mcp_get_fixed_asset(%L::uuid, %L)', pg_temp.id('van'), 'none')) ? 'rows',
  false, 'rows none leaves the months out');
select ok(pg_temp.mcp(format('select public.mcp_get_fixed_asset(%L::uuid, %L)', pg_temp.id('van'), 'none')) -> 'disposal' is not null
  and pg_temp.mcp(format('select public.mcp_get_fixed_asset(%L::uuid, %L)', pg_temp.id('van'), 'none')) -> 'disposal' <> 'null'::jsonb,
  'and still returns the disposal');

-- 11-12. Another company's line history is null; the owner still reads it.
select tests.authenticate_as('f1396l_owner');
select ok(jsonb_array_length(public.mcp_record_history(pg_temp.id('fee1')) -> 'entries') >= 1,
  'the owner reads the line''s history');
reset role;
select tests.authenticate_as('f1396l_other');
select is(public.mcp_record_history(pg_temp.id('fee1')), null,
  'another company''s line history is null');
reset role;

-- 13-16. The company header's projects carry only id and name, in the dashboard's quiet-day name order.
select ok(
  (select bool_and(
     p ? 'id' and p ? 'name'
     and (select count(*) from jsonb_object_keys(p) k) = 2)
   from jsonb_array_elements(pg_temp.mcp('select public.mcp_company_header()') -> 'projects') p),
  'each project on the header has only id and name');
select is(jsonb_array_length(pg_temp.mcp('select public.mcp_company_header()') -> 'projects'),
  (select count(*)::integer from public.projects where company_id = pg_temp.id('co')),
  'the header still lists every project');
select tests.authenticate_as('f1396l_other');
select is(public.mcp_company_header() ->> 'name', 'Example Other Ledger Page Co',
  'another company reads its own header');
reset role;
select tests.authenticate_as('f1396l_owner');
select is(public.mcp_get_fixed_asset(pg_temp.id('van'), 'all') ->> 'asset_id', pg_temp.id('van')::text,
  'rows all still reads the sold asset');
reset role;

select * from finish();
rollback;
