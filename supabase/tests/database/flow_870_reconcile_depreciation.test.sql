-- FLOW-870: get_reconciliation returns at most 2000 lines and says lines_truncated; the reconciled-line lock holds the
-- line's doc_date and bank account too (decision 0276); a fixed asset is placed in service on or after 1950-01-01.
-- Invented data, @example.com only.

begin;

select plan(11);

select tests.create_supabase_user('f870_owner', 'owner870@example.com');

create temp table f870 (label text primary key, id uuid);
grant all on f870 to authenticated, service_role;
create or replace function pg_temp.id(p_label text)
returns uuid language sql set search_path = '' as $$ select id from pg_temp.f870 where label = p_label; $$;
grant execute on function pg_temp.id(text) to authenticated, service_role;

create or replace function pg_temp.mcp(p_sql text)
returns jsonb
language plpgsql
set search_path = ''
as $$
declare
  uid uuid := tests.get_supabase_uid('f870_owner');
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

select tests.authenticate_as('f870_owner');
select public.create_company('Example Hardening Co', true);
reset role;
insert into f870 (label, id) select 'company', id from public.companies where name = 'Example Hardening Co';
select public.store_mcp_credential(
  tests.get_supabase_uid('f870_owner'), 'hash-f870-write-1', array['read','write'], now() + interval '90 days', 'pepper-1'
);
insert into f870 (label, id) select 'write', id from private.mcp_credentials where token_hash = 'hash-f870-write-1';

-- Account acct-big: 2001 bank lines in March. Account acct-1: two lines.
insert into public.transactions (
  company_id, direction, doc_kind, line_status, amount_gross, amount_net, amount_original, vat_amount,
  vat_status, doc_date, cash_date, currency, source, external_id, idempotency_key, description, provider_meta
)
select pg_temp.id('company'), 'expense', 'receipt', 'posted', -100, -100, 100, 0, 'unknown',
  date '2026-03-01' + (i % 28), date '2026-03-01' + (i % 28), 'USD', 'mercury', 'big-' || i, 'f870:big-' || i,
  'Example fee ' || i, jsonb_build_object('account_id', 'acct-big')
from generate_series(1, 2001) i;
insert into public.transactions (
  company_id, direction, doc_kind, line_status, amount_gross, amount_net, amount_original, vat_amount,
  vat_status, doc_date, cash_date, currency, source, external_id, idempotency_key, description, provider_meta
)
select pg_temp.id('company'), v.dir::public.txn_direction, 'receipt', 'posted', v.amt, v.amt, abs(v.amt), 0, 'unknown',
  v.d, v.d, 'USD', 'mercury', v.k, 'f870:' || v.k, v.descr, jsonb_build_object('account_id', 'acct-1')
from (values
  ('income', 300000::bigint, date '2026-03-05', 'm-rent', 'Example rent'),
  ('expense', -50000::bigint, date '2026-03-20', 'm-fee', 'Example fee')
) v(dir, amt, d, k, descr);
insert into f870 (label, id) select replace(idempotency_key, 'f870:', ''), id from public.transactions
where idempotency_key in ('f870:m-rent', 'f870:m-fee');

-- 1-3. The lines of a big statement stop at 2000 and say so; a small one says it is whole.
insert into f870 (label, id) select 'rec_big', (pg_temp.mcp(
  'select public.mcp_start_reconciliation(''f870-s1'', ''acct-big'', ''2026-03-31'', 0, 0, false)') -> 'data' ->> 'reconciliation_id')::uuid;
select is(jsonb_array_length(pg_temp.mcp(format('select public.mcp_get_reconciliation(%L::uuid)', pg_temp.id('rec_big'))) -> 'lines'),
  2000, 'get_reconciliation returns at most 2000 lines');
select is(pg_temp.mcp(format('select public.mcp_get_reconciliation(%L::uuid)', pg_temp.id('rec_big'))) ->> 'lines_truncated',
  'true', 'and says the lines were cut');
insert into f870 (label, id) select 'rec1', (pg_temp.mcp(
  'select public.mcp_start_reconciliation(''f870-s2'', ''acct-1'', ''2026-03-31'', 350000, 100000)') -> 'data' ->> 'reconciliation_id')::uuid;
select is(pg_temp.mcp(format('select public.mcp_get_reconciliation(%L::uuid)', pg_temp.id('rec1'))) ->> 'lines_truncated',
  'false', 'a statement with fewer lines says it is whole');

-- 4-7. Finished: a person cannot move a reconciled line's date or bank account; its coding stays free.
select is(pg_temp.mcp(format('select public.mcp_set_reconciliation(%L, %L::uuid, %L, null)', 'f870-f1', pg_temp.id('rec1'), 'finish'))
  -> 'data' ->> 'status', 'finished', 'the statement finishes');
select set_config('request.jwt.claim.sub', tests.get_supabase_uid('f870_owner')::text, true),
  set_config('request.jwt.claims', json_build_object('sub', tests.get_supabase_uid('f870_owner'), 'role', 'authenticated')::text, true);
select throws_ok(
  format('update public.transactions set doc_date = %L where id = %L', '2026-03-21', pg_temp.id('m-fee')),
  'P0001', 'the line is reconciled', 'a person cannot change a reconciled line''s doc_date');
select throws_ok(
  format('update public.transactions set provider_meta = provider_meta || %L::jsonb where id = %L', '{"account_id": "acct-2"}', pg_temp.id('m-fee')),
  'P0001', 'the line is reconciled', 'nor move it to another bank account');
select lives_ok(
  format('update public.transactions set description = %L where id = %L', 'Example bank fee', pg_temp.id('m-fee')),
  'but can still change its description');
select set_config('request.jwt.claims', '', true), set_config('request.jwt.claim.sub', '', true);

-- 8-11. A fixed asset placed in service before 1950 is refused; on 1950-01-01 it is created.
select is(pg_temp.mcp(
  'select public.mcp_create_fixed_asset(''f870-a1'', ''Example old asset'', ''macrs_3'', ''1949-12-31''::date, 100000)')
  -> 'error' ->> 'message', 'placed_in_service is before 1950', 'an asset placed in service before 1950 is refused');
select is((select count(*)::integer from public.fixed_assets where company_id = pg_temp.id('company')), 0, 'and nothing is created');
insert into f870 (label, id) select 'asset', (pg_temp.mcp(
  'select public.mcp_create_fixed_asset(''f870-a2'', ''Example tool'', ''macrs_3'', ''1950-01-01''::date, 100000)')
  -> 'data' ->> 'asset_id')::uuid;
select isnt(pg_temp.id('asset'), null, 'an asset placed in service on 1950-01-01 is created');
insert into f870 (label, id) select 'fresh', (pg_temp.mcp(format(
  'select public.mcp_create_fixed_asset(%L, %L, %L, %L::date, %s)', 'f870-a4', 'Example new tool', 'macrs_3', current_date, 100000))
  -> 'data' ->> 'asset_id')::uuid;
select is(pg_temp.mcp(format(
  'select public.mcp_update_fixed_asset(%L, %L::uuid, %L::jsonb)', 'f870-a3', pg_temp.id('fresh'), '{"placed_in_service": "1949-06-01"}'))
  -> 'error' ->> 'message', 'placed_in_service is before 1950', 'and cannot be moved before 1950');

select * from finish();

rollback;
