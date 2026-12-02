-- FLOW-1386 (decision 0275): the extended reports read the same legs as the balance sheet and agree
-- with it and with each other: the trial balance balances, the general ledger's closing balances are
-- the balance sheet's, every journal entry balances, the cash flow statement reconciles to the bank,
-- and the depreciation schedule is the fixed assets' rows. @example.com only.

begin;

select plan(23);

select tests.create_supabase_user('f1386_owner', 'owner1386@example.com');
select tests.create_supabase_user('f1386_other', 'other1386@example.com');

create temp table f1386 (label text primary key, id uuid);
grant all on f1386 to authenticated, service_role;
create or replace function pg_temp.id(p_label text)
returns uuid language sql set search_path = '' as $$ select id from pg_temp.f1386 where label = p_label; $$;
grant execute on function pg_temp.id(text) to authenticated, service_role;

create or replace function pg_temp.mcp(p_sql text)
returns jsonb
language plpgsql
set search_path = ''
as $$
declare
  uid uuid := tests.get_supabase_uid('f1386_owner');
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

select tests.authenticate_as('f1386_owner');
select public.create_company('Example Reports Co', true);
select public.upsert_project(null, 'Example Oak House', null, null, null);
reset role;
insert into f1386 (label, id) select 'company', id from public.companies where name = 'Example Reports Co';
insert into f1386 (label, id) select 'oak', id from public.projects where name = 'Example Oak House';
select public.store_mcp_credential(
  tests.get_supabase_uid('f1386_owner'), 'hash-f1386-write-1', array['read','write'], now() + interval '90 days', 'pepper-1'
);
insert into f1386 (label, id) select 'write', id from private.mcp_credentials where token_hash = 'hash-f1386-write-1';

insert into public.categories (company_id, name, kind, sort_order)
values (pg_temp.id('company'), 'Example rent', 'income', 900), (pg_temp.id('company'), 'Example repairs', 'expense', 901);

-- Rent in, a repair out (bank lines), and a building that depreciates (journal entries).
insert into public.transactions (
  company_id, direction, doc_kind, line_status, amount_gross, amount_net, amount_original, vat_amount,
  vat_status, doc_date, cash_date, currency, source, idempotency_key, description, category_id, project_id,
  pnl_role, user_assigned
)
select pg_temp.id('company'), v.direction::public.txn_direction, 'receipt', 'posted', v.amt, v.amt, abs(v.amt), 0, 'unknown',
  v.d, v.d, 'USD', 'manual', v.k, v.descr,
  (select c.id from public.categories c where c.company_id = pg_temp.id('company') and c.name = v.cat),
  pg_temp.id('oak'), 'project', true
from (values
  ('income', 250000::bigint, date '2026-02-03', 'f1386:rent', 'Example tenant rent', 'Example rent'),
  ('expense', -40000::bigint, date '2026-02-10', 'f1386:repair', 'Example plumber', 'Example repairs')
) v(direction, amt, d, k, descr, cat);

select is(
  pg_temp.mcp(format('select public.mcp_create_fixed_asset(%L, %L, %L, %L::date, %s, %L::uuid, %s, 0, null, null, 0, null, %L)',
    'f1386-house', 'Example Oak House building', 'residential_rental', '2026-01-15', 27500000, pg_temp.id('oak'), 0, 'USD')) ->> 'ok',
  'true',
  'a building that depreciates monthly'
);

-- ---------------------------------------------------------------------------------------------
-- The trial balance.
-- ---------------------------------------------------------------------------------------------
create temp table tb as select pg_temp.mcp(format('select public.mcp_trial_balance(%L::date, null, null)', current_date)) as r;
select is((select r -> 'currencies' -> 0 ->> 'balanced' from tb), 'true', 'the trial balance balances');
select is(
  (select (r -> 'currencies' -> 0 ->> 'total_debit_minor')::bigint from tb),
  (select sum((a ->> 'debit_minor')::bigint) from tb, jsonb_array_elements(r -> 'currencies' -> 0 -> 'accounts') a)::bigint,
  'its total is the sum of its debits'
);
select ok(
  exists (select 1 from tb, jsonb_array_elements(r -> 'currencies' -> 0 -> 'accounts') a
          where a ->> 'name' = 'Accumulated depreciation' and (a ->> 'credit_minor')::bigint > 0),
  'Accumulated depreciation carries a credit'
);
select is(
  (select r -> 'currencies' -> 0 ->> 'balanced' from (select pg_temp.mcp('select public.mcp_trial_balance(''2026-06-30'', ''2026-04-01'', null)') r) q),
  'true',
  'with an earlier year start, the P&L before it is one retained earnings line, and it still balances'
);
select ok(
  exists (select 1 from (select pg_temp.mcp('select public.mcp_trial_balance(''2026-06-30'', ''2026-04-01'', null)') r) q,
          jsonb_array_elements(q.r -> 'currencies' -> 0 -> 'accounts') a where a ->> 'name' = 'Retained earnings (prior periods)'),
  'the retained earnings line is there'
);

-- ---------------------------------------------------------------------------------------------
-- The general ledger agrees with the balance sheet.
-- ---------------------------------------------------------------------------------------------
create temp table gl as select pg_temp.mcp(format('select public.mcp_general_ledger(%L::date, %L::date)', '2026-01-01', current_date)) as r;
create temp table bs as select pg_temp.mcp(format('select public.mcp_balance_sheet(%L::date, null)', current_date)) as r;
select is(
  (select -(a ->> 'closing_minor')::bigint from gl, jsonb_array_elements(r -> 'accounts') a where a ->> 'name' = 'Accumulated depreciation'),
  (select sum((x ->> 'balance_minor')::bigint) from bs, jsonb_array_elements(r -> 'currencies' -> 0 -> 'assets' -> 'accounts') x
   where x ->> 'name' = 'Accumulated depreciation')::bigint * -1,
  'the general ledger closes Accumulated depreciation at the balance sheet''s balance'
);
select is(
  (select sum((a ->> 'closing_minor')::bigint) from gl, jsonb_array_elements(r -> 'accounts') a)::bigint,
  0::bigint,
  'every account''s closing balances add up to zero (double entry)'
);
insert into f1386 (label, id)
select 'accum', a.id from public.accounts a where a.company_id = pg_temp.id('company') and a.name = 'Accumulated depreciation';
create temp table gla as select pg_temp.mcp(format(
  'select public.mcp_general_ledger(%L::date, %L::date, %L::uuid, null, null, 2, 0)', '2026-01-01', current_date, pg_temp.id('accum'))) as r;
select is(jsonb_array_length((select r -> 'lines' from gla)), 2, 'one account''s lines page');
select is((select r ->> 'has_more' from gla), 'true', 'and say there are more');
select is(
  (select (r -> 'lines' -> 1 ->> 'balance_minor')::bigint from gla),
  -((select (r -> 'lines' -> 0 ->> 'credit_minor')::bigint from gla) + (select (r -> 'lines' -> 1 ->> 'credit_minor')::bigint from gla)),
  'with a running balance'
);

-- ---------------------------------------------------------------------------------------------
-- The journal.
-- ---------------------------------------------------------------------------------------------
create temp table jr as select pg_temp.mcp(format('select public.mcp_journal(%L::date, %L::date, null, 200, 0)', '2026-01-01', current_date)) as r;
select ok(
  (select bool_and((e ->> 'balanced')::boolean) from jr, jsonb_array_elements(r -> 'entries') e),
  'every entry in the journal balances'
);
select is(
  (select count(*)::integer from jr, jsonb_array_elements(r -> 'entries') e where e ->> 'kind' = 'journal_entry'),
  (select count(*)::integer from public.depreciation_rows d join public.fixed_assets f on f.id = d.asset_id
   where f.company_id = pg_temp.id('company') and d.entry_id is not null),
  'the depreciation months are journal entries in it'
);

-- ---------------------------------------------------------------------------------------------
-- The cash flow statement reconciles.
-- ---------------------------------------------------------------------------------------------
create temp table cf as select pg_temp.mcp(format('select public.mcp_cash_flow_statement(%L::date, %L::date, null)', '2026-01-01', current_date)) as r;
select is((select r -> 'currencies' -> 0 ->> 'reconciles' from cf), 'true', 'net income, adjustments and the sections add up to the bank''s change');
select is(
  (select (r -> 'currencies' -> 0 ->> 'cash_change_minor')::bigint from cf),
  210000::bigint,
  'the bank moved rent less the repair'
);
select is(
  (select (r -> 'currencies' -> 0 ->> 'depreciation_minor')::bigint from cf),
  (select sum(d.amount_minor) from public.depreciation_rows d join public.fixed_assets f on f.id = d.asset_id
   where f.company_id = pg_temp.id('company') and d.entry_id is not null)::bigint,
  'depreciation is added back'
);

-- ---------------------------------------------------------------------------------------------
-- The depreciation schedule, and another company.
-- ---------------------------------------------------------------------------------------------
select is(
  (select (a ->> 'depreciation_minor')::bigint from jsonb_array_elements(
    pg_temp.mcp('select public.mcp_depreciation_schedule(2026, null)') -> 'assets') a),
  (select sum(d.amount_minor) from public.depreciation_rows d join public.fixed_assets f on f.id = d.asset_id
   where f.company_id = pg_temp.id('company') and d.period between '2026-01-01' and '2026-12-01')::bigint,
  'the 2026 schedule is the asset''s 2026 months, posted and planned'
);
select cmp_ok(
  jsonb_array_length(pg_temp.mcp(format('select public.mcp_journal(%L::date, %L::date, null, 200, 0)', '2026-01-01', current_date)) -> 'entries'),
  '>', 2,
  'the owner reads the journal (the control for the next checks)'
);
select is(
  jsonb_array_length(pg_temp.mcp(format('select public.mcp_journal(%L::date, %L::date, null, 1, 0)', '2026-01-01', current_date)) -> 'entries'),
  1,
  'and it pages'
);
select tests.authenticate_as('f1386_other');
select public.create_company('Example Bystander Co', true);
select is(
  jsonb_array_length(public.mcp_journal('2026-01-01', current_date, null, 200, 0) -> 'entries'),
  0,
  'another company reads none of the journal'
);
select is(
  public.mcp_general_ledger('2026-01-01', current_date, pg_temp.id('accum'), null, null, 10, 0),
  null,
  'nor the general ledger of the owner''s account'
);
select is(
  jsonb_array_length(public.mcp_trial_balance(current_date, null, null) -> 'currencies'),
  0,
  'nor the owner''s balances in its trial balance'
);
select is(
  jsonb_array_length(public.mcp_depreciation_schedule(2026, null) -> 'assets'),
  0,
  'nor the owner''s fixed assets'
);
reset role;

select * from finish();
rollback;
