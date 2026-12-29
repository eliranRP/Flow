-- FLOW-1396 pages the accounting reads. The acceptance file checks paging and uncleared_only apart,
-- and FLOW-1440 checks a transfer leg on the plain reconciliation answer. These checks pin the
-- combinations those leave open: a page of uncleared lines, a transfer flag on a paged line, a
-- viewer of the company, oldest-first history paging, a status-and-project asset list, and a
-- company header on a day whose only line is dated by cash_date. Invented data, @example.com only.

begin;

select plan(23);

select tests.create_supabase_user('f1396p_owner', 'owner1396p@example.com');
select tests.create_supabase_user('f1396p_viewer', 'viewer1396p@example.com');
select tests.create_supabase_user('f1396p_other', 'other1396p@example.com');

create temp table f1396p (label text primary key, id uuid);
grant all on f1396p to authenticated, service_role;
create or replace function pg_temp.id(p_label text)
returns uuid language sql set search_path = '' as $$ select id from pg_temp.f1396p where label = p_label; $$;
grant execute on function pg_temp.id(text) to authenticated, service_role;

create or replace function pg_temp.mcp(p_sql text)
returns jsonb
language plpgsql
set search_path = ''
as $$
declare
  uid uuid := tests.get_supabase_uid('f1396p_owner');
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

insert into f1396p (label, id) values
  ('co', tests.fixture_company('f1396p_owner', 'Example Read Pages Co')),
  ('co_b', tests.fixture_company('f1396p_other', 'Example Other Read Pages Co'));
insert into public.company_members (company_id, user_id, role)
values (pg_temp.id('co'), tests.get_supabase_uid('f1396p_viewer'), 'viewer');
insert into public.active_companies (user_id, company_id)
values (tests.get_supabase_uid('f1396p_viewer'), pg_temp.id('co'));
select public.store_mcp_credential(
  tests.get_supabase_uid('f1396p_owner'), 'hash-f1396p-write-1', array['read','write'], now() + interval '90 days', 'pepper-1'
);
insert into f1396p (label, id) select 'write', id from private.mcp_credentials where token_hash = 'hash-f1396p-write-1';

insert into f1396p (label, id) values
  ('maple', tests.fixture_project(pg_temp.id('co'), 'Example Maple Ave')),
  ('birch', tests.fixture_project(pg_temp.id('co'), 'Example Birch St')),
  ('other_proj', tests.fixture_project(pg_temp.id('co_b'), 'Example Other Rd'));

-- Four ledger lines on one account, oldest first by cash date, plus a transfer leg beside them.
insert into public.transactions (
  company_id, direction, doc_kind, line_status, amount_gross, amount_net, amount_original, vat_amount,
  vat_status, doc_date, cash_date, currency, source, external_id, idempotency_key, description, provider_meta
)
select pg_temp.id('co'), 'expense', 'receipt', 'posted', -1000 * i, -1000 * i, 1000 * i, 0, 'unknown',
  date '2026-03-01' + i, date '2026-03-01' + i, 'USD', 'mercury', 'page-' || i, 'f1396p:page-' || i,
  'Example page fee ' || i, jsonb_build_object('account_id', 'acct-page')
from generate_series(1, 4) i;
insert into f1396p (label, id)
select 'fee' || i, t.id
from generate_series(1, 4) i
join public.transactions t on t.idempotency_key = 'f1396p:page-' || i;
insert into public.bank_transfer_legs (
  company_id, provider, external_id, bank_account_id, currency, amount_minor, cash_date, reason
) values (
  pg_temp.id('co'), 'mercury', 'page-leg', 'acct-page', 'USD', -25000, '2026-03-01', 'own_account_transfer'
);
insert into f1396p (label, id) select 'leg', id from public.bank_transfer_legs
where company_id = pg_temp.id('co') and external_id = 'page-leg';

insert into f1396p (label, id) select 'rec', (pg_temp.mcp(
  'select public.mcp_start_reconciliation(''f1396p-s1'', ''acct-page'', ''2026-03-31'', 0, 0, false)')
  -> 'data' ->> 'reconciliation_id')::uuid;

-- 1-6. uncleared_only pages the lines that are still open, and a paged line still carries the transfer flag.
select is(jsonb_array_length(pg_temp.mcp(format('select public.mcp_get_reconciliation(%L::uuid)', pg_temp.id('rec'))) -> 'lines'),
  5, 'the plain answer lists the four lines and the transfer leg');
select is(
  (select l ->> 'transfer' from jsonb_array_elements(
     pg_temp.mcp(format('select public.mcp_get_reconciliation(%L::uuid, 1, 0)', pg_temp.id('rec'))) -> 'lines') l),
  'true', 'the first paged line is the transfer leg, and still says so');
select pg_temp.mcp(format('select public.mcp_clear_reconciliation_lines(%L, %L::uuid, array[%L::uuid, %L::uuid], true)',
  'f1396p-c1', pg_temp.id('rec'), pg_temp.id('fee1'), pg_temp.id('fee2')));
select is(jsonb_array_length(pg_temp.mcp(format(
  'select public.mcp_get_reconciliation(%L::uuid, 2000, 0, true)', pg_temp.id('rec'))) -> 'lines'),
  3, 'uncleared_only lists the two open lines and the open leg');
select is(jsonb_array_length(pg_temp.mcp(format(
  'select public.mcp_get_reconciliation(%L::uuid, 2, 0, true)', pg_temp.id('rec'))) -> 'lines'),
  2, 'a page of two uncleared lines holds two');
select is(pg_temp.mcp(format(
  'select public.mcp_get_reconciliation(%L::uuid, 2, 0, true)', pg_temp.id('rec'))) ->> 'lines_truncated',
  'true', 'and says more uncleared lines follow');
select is(jsonb_array_length(pg_temp.mcp(format(
  'select public.mcp_get_reconciliation(%L::uuid, 2, 2, true)', pg_temp.id('rec'))) -> 'lines'),
  1, 'the next uncleared page holds the last open line');
select is(pg_temp.mcp(format(
  'select public.mcp_get_reconciliation(%L::uuid, 2, 2, true)', pg_temp.id('rec'))) ->> 'lines_truncated',
  'false', 'and says it is the last uncleared page');

-- 7-9. Oldest-first history pages from the start, not only newest first.
update public.transactions set description = 'Example page fee 1, edited' where id = pg_temp.id('fee1');
update public.transactions set description = 'Example page fee 1, edited again' where id = pg_temp.id('fee1');
select ok(jsonb_array_length(pg_temp.mcp(format('select public.mcp_record_history(%L::uuid)', pg_temp.id('fee1'))) -> 'entries') >= 3,
  'the edited line has an insert and two changes');
select is(
  pg_temp.mcp(format('select public.mcp_record_history(%L::uuid, 1, false, 1)', pg_temp.id('fee1'))) -> 'entries' -> 0 ->> 'id',
  pg_temp.mcp(format('select public.mcp_record_history(%L::uuid)', pg_temp.id('fee1'))) -> 'entries' -> 1 ->> 'id',
  'oldest first with an offset of 1 is the second entry of the plain answer');
select is(pg_temp.mcp(format('select public.mcp_record_history(%L::uuid, 1, false, 1)', pg_temp.id('fee1'))) ->> 'truncated',
  'true', 'and a full oldest-first page says truncated');

-- 10-14. A viewer of the company reads the accounting reads, and cannot read a line's history.
select tests.authenticate_as('f1396p_viewer');
select is(jsonb_array_length(public.mcp_get_reconciliation(pg_temp.id('rec')) -> 'lines'), 5,
  'a viewer reads the reconciliation');
select is(public.mcp_company_header() ->> 'name', 'Example Read Pages Co', 'a viewer reads the company header');
reset role;
insert into f1396p (label, id) select 'van', (pg_temp.mcp(format(
  'select public.mcp_create_fixed_asset(%L, %L, %L, %L::date, %s, %L::uuid)',
  'f1396p-van', 'Example page van', 'macrs_5', current_date, 100000, pg_temp.id('maple')))
  -> 'data' ->> 'asset_id')::uuid;
insert into f1396p (label, id) select 'tool', (pg_temp.mcp(format(
  'select public.mcp_create_fixed_asset(%L, %L, %L, %L::date, %s, %L::uuid)',
  'f1396p-tool', 'Example page tool', 'macrs_3', current_date, 100000, pg_temp.id('birch')))
  -> 'data' ->> 'asset_id')::uuid;
select pg_temp.mcp(format('select public.mcp_dispose_fixed_asset(%L, %L::uuid, %L::date, %L, null)',
  'f1396p-van-sold', pg_temp.id('van'), current_date, 'sold'));
select tests.authenticate_as('f1396p_viewer');
select is(jsonb_array_length(public.mcp_list_fixed_assets() -> 'assets'), 2, 'a viewer lists the assets');
select is(public.mcp_get_fixed_asset(pg_temp.id('tool'), 'none') ->> 'asset_id', pg_temp.id('tool')::text,
  'a viewer reads one asset');
select throws_ok(
  format('select public.mcp_record_history(%L::uuid)', pg_temp.id('fee1')),
  '42501', 'forbidden', 'a viewer cannot read a line''s history');
reset role;

-- 15-17. The asset list keeps a status and a project together, and another company's project lists none.
select is(
  (select jsonb_agg(a ->> 'asset_id' order by a ->> 'asset_id')
   from jsonb_array_elements(pg_temp.mcp(format(
     'select public.mcp_list_fixed_assets(%L, %L::uuid)', 'active', pg_temp.id('birch'))) -> 'assets') a),
  jsonb_build_array(pg_temp.id('tool')::text),
  'active and Birch lists only Birch''s open asset');
select is(jsonb_array_length(pg_temp.mcp(format(
  'select public.mcp_list_fixed_assets(%L, %L::uuid)', 'disposed', pg_temp.id('maple'))) -> 'assets'),
  1, 'disposed and Maple lists the sold van');
select is(jsonb_array_length(pg_temp.mcp(format(
  'select public.mcp_list_fixed_assets(null, %L::uuid)', pg_temp.id('other_proj'))) -> 'assets'),
  0, 'another company''s project lists no assets');

-- 18-20. A line whose cash date is today, and whose document date is not, still orders the header as the dashboard.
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
select is(pg_temp.header_names(current_date) ->> 0, 'Example Birch St',
  'with no line today the header is in name order');
select tests.fixture_line(pg_temp.id('co'), 'f1396p:cash-today', 900000, 'income', pg_temp.id('maple'),
  tests.fixture_category(pg_temp.id('co'), 'Example Rent', 'income'), current_date - 1, 'ILS');
update public.transactions set cash_date = current_date where idempotency_key = 'f1396p:cash-today';
select is(pg_temp.header_names(current_date) ->> 0, 'Example Maple Ave',
  'a cash-date line today puts Maple first, against the name order');
select is(pg_temp.header_names(current_date), pg_temp.dashboard_names(current_date),
  'and in the dashboard''s order on that cash day');

-- 21-22. Another company still reads none of the first company's reconciliation.
select tests.authenticate_as('f1396p_other');
select is(public.mcp_get_reconciliation(pg_temp.id('rec')), null, 'another company''s paged reconciliation is null');
select is(public.mcp_get_fixed_asset(pg_temp.id('tool')), null, 'and none of its assets');
reset role;

select * from finish();
rollback;
