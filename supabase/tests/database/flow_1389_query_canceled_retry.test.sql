-- FLOW-1389: a statement timeout (57014, query_canceled) in a reconciliation or fixed-asset MCP
-- write answers unavailable / retry and is not stored under the idempotency key, so the same key
-- runs again. A test-only trigger raises the timeout. Invented names and figures, @example.com only.

begin;

select plan(11);

select tests.create_supabase_user('f1389_owner', 'f1389-owner@example.com');

create temp table f1389 (label text primary key, id uuid);
grant all on f1389 to authenticated, service_role;

create or replace function pg_temp.id(p_label text)
returns uuid language sql set search_path = '' as $$ select id from pg_temp.f1389 where label = p_label; $$;
grant execute on function pg_temp.id(text) to authenticated, service_role;

create or replace function pg_temp.mcp(p_sql text)
returns jsonb
language plpgsql
set search_path = ''
as $$
declare
  uid uuid := tests.get_supabase_uid('f1389_owner');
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

select tests.authenticate_as('f1389_owner');
select public.create_company('Example Timeout Retry Co', true);
reset role;
insert into f1389 (label, id) select 'company', id from public.companies where name = 'Example Timeout Retry Co';
select public.store_mcp_credential(
  tests.get_supabase_uid('f1389_owner'), 'hash-f1389-write-1', array['read','write'], now() + interval '90 days', 'pepper-1'
);
insert into f1389 (label, id) select 'write', id from private.mcp_credentials where token_hash = 'hash-f1389-write-1';

insert into public.transactions (
  company_id, direction, doc_kind, line_status, amount_gross, amount_net, amount_original, vat_amount,
  vat_status, doc_date, cash_date, currency, source, external_id, idempotency_key, description, provider_meta
)
values (pg_temp.id('company'), 'expense', 'receipt', 'posted', -10000, -10000, 10000, 0, 'unknown',
  '2026-03-10', '2026-03-10', 'USD', 'mercury', 'm-timeout', 'f1389:m-timeout', 'Example timeout line',
  '{"account_id": "acct-1"}');

-- Test-only: raise a statement timeout while f1389.fail is set.
create function public.f1389_fail_reconcile_insert()
returns trigger
language plpgsql
as $$
begin
  if current_setting('f1389.fail', true) = '57014' then
    raise exception 'f1389 test statement timeout' using errcode = 'query_canceled';
  end if;
  return new;
end;
$$;
create trigger f1389_fail_reconcile_insert
  before insert on public.bank_reconciliations
  for each row execute function public.f1389_fail_reconcile_insert();

create function public.f1389_fail_asset_insert()
returns trigger
language plpgsql
as $$
begin
  if current_setting('f1389.fail', true) = '57014' then
    raise exception 'f1389 test statement timeout' using errcode = 'query_canceled';
  end if;
  return new;
end;
$$;
create trigger f1389_fail_asset_insert
  before insert on public.fixed_assets
  for each row execute function public.f1389_fail_asset_insert();

-- 1-4. A timeout starting a statement is a retry, and the same key writes once the timeout is gone.
select set_config('f1389.fail', '57014', true);
select is(
  pg_temp.mcp('select public.mcp_start_reconciliation(''f1389-start'', ''acct-1'', ''2026-03-31'', 0, 0)') -> 'error',
  '{"code": "unavailable", "message": "retry"}'::jsonb,
  'a statement timeout starting a reconciliation returns unavailable'
);
select is(
  (select count(*)::integer from public.bank_reconciliations where company_id = pg_temp.id('company')),
  0,
  'and starts no statement'
);
select is(
  (select count(*)::integer from private.mcp_idempotency where idempotency_key = 'f1389-start'),
  0,
  'the timeout is not stored under the idempotency key'
);
select set_config('f1389.fail', '', true);
select is(
  pg_temp.mcp('select public.mcp_start_reconciliation(''f1389-start'', ''acct-1'', ''2026-03-31'', 0, 0)') ->> 'ok',
  'true',
  'a retry with the timed-out key starts the statement'
);
select is(
  (select count(*)::integer from public.bank_reconciliations where company_id = pg_temp.id('company')),
  1,
  'the retried start added one statement'
);

-- 5-8. The same for creating a fixed asset.
select set_config('f1389.fail', '57014', true);
select is(
  pg_temp.mcp('select public.mcp_create_fixed_asset(''f1389-asset'', ''Example timeout shed'', ''macrs_7'', ''2026-01-15'', 100000)') -> 'error',
  '{"code": "unavailable", "message": "retry"}'::jsonb,
  'a statement timeout creating a fixed asset returns unavailable'
);
select is(
  (select count(*)::integer from public.fixed_assets where company_id = pg_temp.id('company')),
  0,
  'and creates no asset'
);
select is(
  (select count(*)::integer from private.mcp_idempotency where idempotency_key = 'f1389-asset'),
  0,
  'the asset timeout is not stored under the idempotency key'
);
select set_config('f1389.fail', '', true);
select is(
  pg_temp.mcp('select public.mcp_create_fixed_asset(''f1389-asset'', ''Example timeout shed'', ''macrs_7'', ''2026-01-15'', 100000)') ->> 'ok',
  'true',
  'a retry with the timed-out key creates the asset'
);
select is(
  (select count(*)::integer from public.fixed_assets
   where company_id = pg_temp.id('company') and name = 'Example timeout shed'),
  1,
  'the retried create added the asset'
);

-- A stored refusal would replay; a successful retry stores the key once.
select is(
  (select count(*)::integer from private.mcp_idempotency where idempotency_key in ('f1389-start', 'f1389-asset')),
  2,
  'each retried write is stored once'
);

select * from finish();
rollback;
