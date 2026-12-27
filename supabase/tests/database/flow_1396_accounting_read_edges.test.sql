-- FLOW-1396 edges: the accounting reads clamp a page, keep another company's id empty, and
-- treat a missing rows value as every month. Invented data, @example.com only.

begin;

select plan(17);

select tests.create_supabase_user('f1396e_owner', 'owner1396e@example.com');
select tests.create_supabase_user('f1396e_other', 'other1396e@example.com');
select tests.create_supabase_user('f1396e_nobody', 'nobody1396e@example.com');

create temp table f1396e (label text primary key, id uuid);
grant all on f1396e to authenticated, service_role;
create or replace function pg_temp.id(p_label text)
returns uuid language sql set search_path = '' as $$ select id from pg_temp.f1396e where label = p_label; $$;
grant execute on function pg_temp.id(text) to authenticated, service_role;

create or replace function pg_temp.as_mcp(p_user text)
returns void
language plpgsql
as $$
declare
  uid uuid := tests.get_supabase_uid(p_user);
begin
  perform set_config('role', 'authenticated', true);
  perform set_config('request.jwt.claim.sub', uid::text, true);
  perform set_config('request.jwt.claim.role', 'authenticated', true);
  perform set_config('request.jwt.claims',
    json_build_object('sub', uid, 'role', 'authenticated', 'aal', 'aal1', 'mcp_tid', pg_temp.id('write'))::text, true);
end;
$$;
grant execute on function pg_temp.as_mcp(text) to authenticated, service_role;

insert into f1396e (label, id) values
  ('co', tests.fixture_company('f1396e_owner', 'Example Read Edges Co')),
  ('co_b', tests.fixture_company('f1396e_other', 'Example Other Read Edges Co'));
select public.store_mcp_credential(
  tests.get_supabase_uid('f1396e_owner'), 'hash-f1396e-write-1', array['read','write'], now() + interval '90 days', 'pepper-1'
);
insert into f1396e (label, id) select 'write', id from private.mcp_credentials where token_hash = 'hash-f1396e-write-1';
select public.store_mcp_credential(
  tests.get_supabase_uid('f1396e_other'), 'hash-f1396e-write-b', array['read','write'], now() + interval '90 days', 'pepper-1'
);
insert into f1396e (label, id) select 'write_b', id from private.mcp_credentials where token_hash = 'hash-f1396e-write-b';

insert into public.transactions (
  company_id, direction, doc_kind, line_status, amount_gross, amount_net, amount_original, vat_amount,
  vat_status, doc_date, cash_date, currency, source, external_id, idempotency_key, description, provider_meta
)
select pg_temp.id('co'), 'expense', 'receipt', 'posted', -1000 * i, -1000 * i, 1000 * i, 0, 'unknown',
  date '2026-03-01' + i, date '2026-03-01' + i, 'USD', 'mercury', 'e-' || i, 'f1396e:e-' || i,
  'Example edge fee ' || i, jsonb_build_object('account_id', 'acct-edge')
from generate_series(1, 3) i;
insert into f1396e (label, id) select 'fee1', id from public.transactions where idempotency_key = 'f1396e:e-1';

select pg_temp.as_mcp('f1396e_owner');
insert into f1396e (label, id) select 'rec',
  (public.mcp_start_reconciliation('f1396e-s1', 'acct-edge', '2026-03-31', 0, 0, false) -> 'data' ->> 'reconciliation_id')::uuid;
insert into f1396e (label, id) select 'van',
  (public.mcp_create_fixed_asset('f1396e-van', 'Example edge van', 'macrs_5', '2026-01-10', 10000000) -> 'data' ->> 'asset_id')::uuid;
reset role;

-- 1-5. get_reconciliation clamps a page and keeps another company's id empty.
select pg_temp.as_mcp('f1396e_owner');
select is(jsonb_array_length(public.mcp_get_reconciliation(pg_temp.id('rec'), 0) -> 'lines'), 1,
  'a limit of 0 is read as 1');
select is(public.mcp_get_reconciliation(pg_temp.id('rec'), 0) ->> 'lines_truncated', 'true',
  'and still says more follow');
select is(jsonb_array_length(public.mcp_get_reconciliation(pg_temp.id('rec'), 10, -4) -> 'lines'), 3,
  'a negative offset is read as 0');
select is(jsonb_array_length(public.mcp_get_reconciliation(pg_temp.id('rec'), 10, 9) -> 'lines'), 0,
  'an offset past the last line is empty');
select is(public.mcp_get_reconciliation(pg_temp.id('rec'), 10, 9) ->> 'lines_truncated', 'false',
  'and says it is the last page');
select is(public.mcp_get_reconciliation(gen_random_uuid()), null, 'an unknown reconciliation is null');
reset role;
select tests.authenticate_as('f1396e_other');
select is(public.mcp_get_reconciliation(pg_temp.id('rec')), null, 'another company''s reconciliation is null');
reset role;

-- 6-8. get_record_history pages past the end, and an unknown line stays null.
select tests.authenticate_as('f1396e_owner');
select ok(jsonb_array_length(public.mcp_record_history(pg_temp.id('fee1')) -> 'entries') >= 1,
  'a posted line has history');
select is(jsonb_array_length(public.mcp_record_history(pg_temp.id('fee1'), 10, false, 50) -> 'entries'), 0,
  'an offset past the last history entry is empty');
select is(public.mcp_record_history(gen_random_uuid(), 10, true, 5), null,
  'an unknown line with paging is still null');
reset role;

-- 9-13. Fixed assets: a missing rows value is every month; another company's asset is null first.
select tests.authenticate_as('f1396e_owner');
select ok(jsonb_array_length(public.mcp_get_fixed_asset(pg_temp.id('van'), null) -> 'rows') > 0,
  'a null rows value lists every month, as the default does');
select is(jsonb_array_length(public.mcp_list_fixed_assets('sold') -> 'assets'), 0,
  'an unknown status lists no assets');
select is(public.mcp_get_fixed_asset(gen_random_uuid(), 'none'), null,
  'an unknown asset with rows none is null');
reset role;
select tests.authenticate_as('f1396e_other');
select is(public.mcp_get_fixed_asset(pg_temp.id('van'), 'none'), null,
  'another company''s asset with a valid rows value is null');
reset role;

-- 14-16. The company header.
select tests.authenticate_as('f1396e_owner');
select is(public.mcp_company_header() ->> 'name', 'Example Read Edges Co', 'the owner reads the company header');
reset role;
select tests.authenticate_as('f1396e_other');
select is(public.mcp_company_header() ->> 'name', 'Example Other Read Edges Co',
  'another company reads its own header, not the first');
reset role;
select tests.authenticate_as('f1396e_nobody');
select is(public.mcp_company_header(), null, 'a user with no company reads no header');
reset role;

select * from finish();
rollback;
