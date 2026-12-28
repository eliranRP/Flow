-- FLOW-1396 bounds the acceptance file leaves open: a reconciliation page is at most 2000 lines,
-- a history page of 0 is one entry, list_fixed_assets keeps a project filter, and a caller with
-- no company gets a null header. Invented data, @example.com only.

begin;

select plan(10);

select tests.create_supabase_user('f1396b_owner', 'owner1396b@example.com');
select tests.create_supabase_user('f1396b_nobody', 'nobody1396b@example.com');

create temp table f1396b (label text primary key, id uuid);
grant all on f1396b to authenticated, service_role;
create or replace function pg_temp.id(p_label text)
returns uuid language sql set search_path = '' as $$ select id from pg_temp.f1396b where label = p_label; $$;
grant execute on function pg_temp.id(text) to authenticated, service_role;

create or replace function pg_temp.mcp(p_sql text)
returns jsonb
language plpgsql
set search_path = ''
as $$
declare
  uid uuid := tests.get_supabase_uid('f1396b_owner');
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

select tests.authenticate_as('f1396b_owner');
select public.create_company('Example Read Bounds Co', true);
select public.upsert_project(null, 'Example Cedar Rd', null, null, null);
select public.upsert_project(null, 'Example Maple Ave', null, null, null);
reset role;
insert into f1396b (label, id) select 'company', id from public.companies where name = 'Example Read Bounds Co';
insert into f1396b (label, id) select 'cedar', id from public.projects where name = 'Example Cedar Rd';
insert into f1396b (label, id) select 'maple', id from public.projects where name = 'Example Maple Ave';
select public.store_mcp_credential(
  tests.get_supabase_uid('f1396b_owner'), 'hash-f1396b-write-1', array['read','write'], now() + interval '90 days', 'pepper-1'
);
insert into f1396b (label, id) select 'write', id from private.mcp_credentials where token_hash = 'hash-f1396b-write-1';

-- 2001 bank lines: one more than the reconciliation page cap.
insert into public.transactions (
  company_id, direction, doc_kind, line_status, amount_gross, amount_net, amount_original, vat_amount,
  vat_status, doc_date, cash_date, currency, source, external_id, idempotency_key, description, provider_meta
)
select pg_temp.id('company'), 'expense', 'receipt', 'posted', -100, -100, 100, 0, 'unknown',
  date '2026-03-01' + (i % 28), date '2026-03-01' + (i % 28), 'USD', 'mercury', 'bound-' || i, 'f1396b:bound-' || i,
  'Example fee ' || i, jsonb_build_object('account_id', 'acct-bound')
from generate_series(1, 2001) i;

insert into f1396b (label, id) select 'rec', (pg_temp.mcp(
  'select public.mcp_start_reconciliation(''f1396b-s1'', ''acct-bound'', ''2026-03-31'', 0, 0, false)') -> 'data' ->> 'reconciliation_id')::uuid;

select is(jsonb_array_length(pg_temp.mcp(format('select public.mcp_get_reconciliation(%L::uuid)', pg_temp.id('rec'))) -> 'lines'),
  2000, 'the default reconciliation page is 2000 lines');
select is(pg_temp.mcp(format('select public.mcp_get_reconciliation(%L::uuid)', pg_temp.id('rec'))) ->> 'lines_truncated',
  'true', 'and says the remaining line follows');
select is(jsonb_array_length(pg_temp.mcp(format('select public.mcp_get_reconciliation(%L::uuid, 5000)', pg_temp.id('rec'))) -> 'lines'),
  2000, 'a requested page of 5000 is still 2000');
select is(jsonb_array_length(pg_temp.mcp(format('select public.mcp_get_reconciliation(%L::uuid, 2000, 2000)', pg_temp.id('rec'))) -> 'lines'),
  1, 'the page after those 2000 holds the last line');

-- History: a limit of 0 is one entry, the same clamp as a reconciliation page of 0.
insert into public.transactions (
  company_id, direction, doc_kind, line_status, amount_gross, amount_net, amount_original, vat_amount,
  vat_status, doc_date, cash_date, currency, source, external_id, idempotency_key, description, provider_meta
) values (
  pg_temp.id('company'), 'expense', 'receipt', 'posted', -50000, -50000, 50000, 0, 'unknown',
  date '2026-03-20', date '2026-03-20', 'USD', 'mercury', 'hist-1', 'f1396b:hist-1',
  'Example history fee', jsonb_build_object('account_id', 'acct-hist')
);
insert into f1396b (label, id) select 'hist', id from public.transactions where idempotency_key = 'f1396b:hist-1';
update public.transactions set description = 'Example history fee, edited' where id = pg_temp.id('hist');
select ok(jsonb_array_length(pg_temp.mcp(format('select public.mcp_record_history(%L::uuid)', pg_temp.id('hist'))) -> 'entries') >= 2,
  'the history line has an insert and a change');
select is(jsonb_array_length(pg_temp.mcp(format('select public.mcp_record_history(%L::uuid, 0)', pg_temp.id('hist'))) -> 'entries'),
  1, 'a history limit of 0 answers one entry');
select is(pg_temp.mcp(format('select public.mcp_record_history(%L::uuid, 0)', pg_temp.id('hist'))) ->> 'truncated',
  'true', 'and says more follow');

-- The status filter still honours the project: each project lists only its own asset.
insert into f1396b (label, id) select 'cedar_asset', (pg_temp.mcp(format(
  'select public.mcp_create_fixed_asset(%L, %L, %L, %L::date, %s, %L::uuid)',
  'f1396b-cedar', 'Example cedar van', 'macrs_5', current_date, 100000, pg_temp.id('cedar')))
  -> 'data' ->> 'asset_id')::uuid;
insert into f1396b (label, id) select 'maple_asset', (pg_temp.mcp(format(
  'select public.mcp_create_fixed_asset(%L, %L, %L, %L::date, %s, %L::uuid)',
  'f1396b-maple', 'Example maple tool', 'macrs_3', current_date, 100000, pg_temp.id('maple')))
  -> 'data' ->> 'asset_id')::uuid;
select is(
  (select jsonb_agg(a ->> 'asset_id' order by a ->> 'asset_id')
   from jsonb_array_elements(pg_temp.mcp(format('select public.mcp_list_fixed_assets(null, %L::uuid)', pg_temp.id('cedar'))) -> 'assets') a),
  jsonb_build_array(pg_temp.id('cedar_asset')::text),
  'the project filter lists only that project''s asset');
select is(jsonb_array_length(pg_temp.mcp('select public.mcp_list_fixed_assets()') -> 'assets'),
  2, 'and a list without a filter still has both');

-- A signed-in user with no company: the header is null, as get_dashboard is empty.
select tests.authenticate_as('f1396b_nobody');
select is(public.mcp_company_header(), null::jsonb, 'a caller with no company gets a null header');
select tests.clear_authentication();
reset role;

select * from finish();
rollback;
