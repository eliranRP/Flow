-- FLOW-1385 (decision 0274): fixed assets that post their own depreciation. The US tax schedules
-- (Pub 946 Tables A-1, A-6), posting of the due months as journal entries, adoption of depreciation
-- already booked, changes to the future only, the lock on a posted month, disposal with recapture,
-- delete and undo, and the reads. Dates are relative to today, so the test passes in any month.
-- @example.com only.

begin;

select plan(65);

do $users$
begin
  perform tests.create_supabase_user('f1385_owner', 'owner1385@example.com');
  perform tests.create_supabase_user('f1385_other', 'other1385@example.com');
end
$users$;

create temp table f1385 (label text primary key, id uuid);
grant all on f1385 to authenticated, service_role;
create temp table r1385 (label text primary key, r jsonb);
grant all on r1385 to authenticated, service_role;

create or replace function pg_temp.id(p_label text)
returns uuid
language sql
set search_path = ''
as $$ select id from pg_temp.f1385 where label = p_label; $$;
grant execute on function pg_temp.id(text) to authenticated, service_role;

create or replace function pg_temp.mcp(p_sql text)
returns jsonb
language plpgsql
set search_path = ''
as $$
declare
  uid uuid := tests.get_supabase_uid('f1385_owner');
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

select tests.authenticate_as('f1385_owner');
select public.create_company('Example Depreciation Co', true);
select public.upsert_project(null, 'Example Maple House', null, null, null);
reset role;
insert into f1385 (label, id) select 'company', id from public.companies where name = 'Example Depreciation Co';
insert into f1385 (label, id) select 'maple', id from public.projects where name = 'Example Maple House';
select tests.authenticate_as('f1385_other');
select public.create_company('Example Bystander Co', true);
reset role;

select public.store_mcp_credential(
  tests.get_supabase_uid('f1385_owner'), 'hash-f1385-write-1', array['read','write'], now() + interval '90 days', 'pepper-1'
);
insert into f1385 (label, id) select 'write', id from private.mcp_credentials where token_hash = 'hash-f1385-write-1';

-- ---------------------------------------------------------------------------------------------
-- 1-5. The schedules match the IRS tables and add up to the cent.
-- ---------------------------------------------------------------------------------------------
select is(
  (select sum(amount)::bigint from private.fa_base('residential_rental', null, '2020-01-15', 1000000, null) where period < '2021-01-01'),
  34848::bigint,
  'residential rental placed in service in January: year 1 is 3.485% (Table A-6), to the cent'
);
select is(
  (select count(*)::integer || ':' || sum(amount) from private.fa_base('residential_rental', null, '2020-01-15', 27500000, null)),
  '331:27500000',
  '27.5 years mid-month is 331 months that add up to the basis'
);
select is(
  (select array_agg(s order by y) from (
    select extract(year from period) y, sum(amount)::bigint s
    from private.fa_base('macrs_7', null, '2020-09-01', 1000000, null) group by 1) q),
  array[142900, 244900, 174900, 124900, 89300, 89200, 89300, 44600]::bigint[],
  'MACRS 7-year half-year: Table A-1 year by year'
);
select is(
  (select sum(amount)::bigint from private.fa_base('macrs_5', null, '2020-07-01', 1000000, '2022-03-10')),
  616000::bigint,
  'a disposal in year 3 of MACRS 5-year takes half of year 3 (20 + 32 + 9.6%)'
);
select is(
  (select sum(amount)::bigint from private.fa_base('residential_rental', null, '2020-01-15', 27500000, '2020-01-20')),
  null::bigint,
  'placed in service and disposed of in the same month: nothing (mid-month both ends)'
);

-- ---------------------------------------------------------------------------------------------
-- 6-14. A rental building: the due months post at once, as journal entries on the project.
-- ---------------------------------------------------------------------------------------------
insert into r1385 values ('house', pg_temp.mcp(format(
  'select public.mcp_create_fixed_asset(%L, %L, %L, %L::date, %s, %L::uuid, %s)',
  'f1385-house', 'Example Maple House building', 'residential_rental', pg_temp.m(14) + 14, 30000000,
  pg_temp.id('maple'), 5000000)));
select is((select r ->> 'ok' from r1385 where label = 'house'), 'true', 'the building is created');
insert into f1385 (label, id) select 'house', (r -> 'data' ->> 'asset_id')::uuid from r1385 where label = 'house';
select is(
  (select r -> 'data' ->> 'depreciable_minor' || ':' || (r -> 'data' ->> 'recovery_years') || ':' || (r -> 'data' ->> 'method')
   from r1385 where label = 'house'),
  '25000000:27.5:straight_line_mid_month',
  'land is not depreciated; 27.5 years, straight-line mid-month'
);
select is(
  (select sum(d.amount_minor)::bigint from public.depreciation_rows d where d.asset_id = pg_temp.id('house')),
  25000000::bigint,
  'the months add up to the depreciable basis'
);
select is(
  (select count(*)::integer from public.depreciation_rows d where d.asset_id = pg_temp.id('house') and d.entry_id is not null),
  14,
  'every month due (the 14 past months) is posted at once'
);
select is(
  (select count(*)::integer from public.depreciation_rows d
   where d.asset_id = pg_temp.id('house') and d.entry_id is null and d.due_date < current_date),
  0,
  'nothing due is left planned'
);
select is(
  (select d.amount_minor from public.depreciation_rows d where d.asset_id = pg_temp.id('house') and d.seq = 1),
  (select d.amount_minor / 2 from public.depreciation_rows d where d.asset_id = pg_temp.id('house') and d.seq = 2)
    + case when (select d.amount_minor % 2 from public.depreciation_rows d where d.asset_id = pg_temp.id('house') and d.seq = 2) = 1 then 1 else 0 end,
  'the first month is half a month (mid-month)'
);
select is(
  (select sum(l.amount_minor)::bigint from public.legs l
   join public.depreciation_rows d on d.entry_id = l.transaction_id
   join public.accounts a on a.id = l.account_id
   where d.asset_id = pg_temp.id('house') and a.name = 'Accumulated depreciation'),
  -(select sum(d.amount_minor) from public.depreciation_rows d where d.asset_id = pg_temp.id('house') and d.entry_id is not null)::bigint,
  'each posted month credits Accumulated depreciation'
);
select is(
  (select coalesce(sum(l.amount_net), 0)::bigint from private.pnl_lines l
   join public.depreciation_rows d on d.entry_id = l.transaction_id
   where d.asset_id = pg_temp.id('house') and l.in_pnl and l.project_id = pg_temp.id('maple')),
  -(select sum(d.amount_minor) from public.depreciation_rows d where d.asset_id = pg_temp.id('house') and d.entry_id is not null)::bigint,
  'and is an expense on the project''s P&L'
);
select is(
  (select count(*)::integer from public.categories c
   where c.company_id = pg_temp.id('company') and c.name = 'Depreciation' and c.kind = 'expense'),
  1,
  'the Depreciation expense category is made when missing'
);

-- ---------------------------------------------------------------------------------------------
-- 15-18. A posted month is locked; the daily job posts nothing twice.
-- ---------------------------------------------------------------------------------------------
select is(
  pg_temp.mcp(format('select public.mcp_reverse_journal_entry(%L, %L::uuid, null, null)', 'f1385-rev',
    (select d.entry_id from public.depreciation_rows d where d.asset_id = pg_temp.id('house') and d.seq = 2))) -> 'error' ->> 'message',
  'the entry belongs to a depreciation schedule',
  'a posted month cannot be reversed by hand'
);
select throws_ok(
  format('delete from public.transactions where id = %L',
    (select d.entry_id from public.depreciation_rows d where d.asset_id = pg_temp.id('house') and d.seq = 2)),
  'P0001', 'the entry belongs to a depreciation schedule',
  'nor deleted'
);
select is(private.depreciation_post_due(), 0, 'the daily job finds nothing more to post');
select ok(
  not exists (select 1 from pg_extension where extname = 'pg_cron')
    or exists (select 1 from cron.job where jobname = 'flow-depreciation-post' and schedule = '47 0 * * *'),
  'flow-depreciation-post runs daily where pg_cron is installed'
);

-- ---------------------------------------------------------------------------------------------
-- 19-23. Changes touch only the months not posted.
-- ---------------------------------------------------------------------------------------------
create temp table posted_before as
select d.seq, d.amount_minor, d.entry_id from public.depreciation_rows d
where d.asset_id = pg_temp.id('house') and d.entry_id is not null;
insert into r1385 values ('upd', pg_temp.mcp(format(
  'select public.mcp_update_fixed_asset(%L, %L::uuid, %L::jsonb)', 'f1385-upd', pg_temp.id('house'),
  '{"cost_basis_minor": 32000000}')));
select is((select r ->> 'ok' from r1385 where label = 'upd'), 'true', 'a capital improvement raises the basis');
select is(
  (select count(*)::integer from posted_before b
   join public.depreciation_rows d on d.asset_id = pg_temp.id('house') and d.seq = b.seq
     and d.amount_minor = b.amount_minor and d.entry_id = b.entry_id),
  14,
  'the posted months stay as they were posted'
);
select is(
  (select sum(d.amount_minor)::bigint from public.depreciation_rows d where d.asset_id = pg_temp.id('house')),
  27000000::bigint,
  'and what remains is spread so the months add up to the new depreciable basis'
);
select is(
  pg_temp.mcp(format('select public.mcp_update_fixed_asset(%L, %L::uuid, %L::jsonb)', 'f1385-upd-2', pg_temp.id('house'),
    '{"placed_in_service": "2020-01-01"}')) -> 'error' ->> 'message',
  'depreciation is already posted',
  'the date placed in service is fixed once a month is posted'
);
select is(
  pg_temp.mcp(format('select public.mcp_undo(%L, %L, %L::uuid)', 'f1385-undo-upd', 'fixed_asset_update', pg_temp.id('house'))) ->> 'ok',
  'true',
  'undo puts the basis back'
);

-- ---------------------------------------------------------------------------------------------
-- 24-27. Depreciation already booked is adopted, not posted again.
-- ---------------------------------------------------------------------------------------------
insert into r1385 values ('fridge', pg_temp.mcp(format(
  'select public.mcp_create_fixed_asset(%L, %L, %L, %L::date, %s, %L::uuid, 0, 0, null, null, %s, %L::date)',
  'f1385-fridge', 'Example refrigerator', 'macrs_5', pg_temp.m(30), 200000, pg_temp.id('maple'),
  40000, (pg_temp.m(19) - 1))));
select is((select r ->> 'ok' from r1385 where label = 'fridge'), 'true', 'an asset with depreciation already booked is created');
insert into f1385 (label, id) select 'fridge', (r -> 'data' ->> 'asset_id')::uuid from r1385 where label = 'fridge';
select is(
  (select sum(d.amount_minor)::bigint from public.depreciation_rows d where d.asset_id = pg_temp.id('fridge') and d.kind = 'prior'),
  40000::bigint,
  'the months through prior_through are prior rows that add up to what was booked'
);
select is(
  (select count(*)::integer from public.depreciation_rows d where d.asset_id = pg_temp.id('fridge') and d.kind = 'prior' and d.entry_id is not null),
  0,
  'and post nothing'
);
select is(
  (select sum(d.amount_minor)::bigint from public.depreciation_rows d where d.asset_id = pg_temp.id('fridge')),
  200000::bigint,
  'the rest is spread so the asset still depreciates to its basis'
);
select is(
  pg_temp.mcp(format('select public.mcp_update_fixed_asset(%L, %L::uuid, %L::jsonb)', 'f1385-fridge-mid', pg_temp.id('fridge'),
    jsonb_build_object('prior_depreciation_minor', 40000, 'prior_through', pg_temp.m(20) + 9))) -> 'data' ->> 'prior_through',
  (pg_temp.m(19) - 1)::text,
  'a prior_through inside a month is taken to that month''s last day (FLOW-1389)'
);

-- ---------------------------------------------------------------------------------------------
-- 28-32. Disposal stops the schedule and reports the gain and the recapture.
-- ---------------------------------------------------------------------------------------------
insert into r1385 values ('sold', pg_temp.mcp(format(
  'select public.mcp_dispose_fixed_asset(%L, %L::uuid, %L::date, %L, %s)',
  'f1385-sold', pg_temp.id('fridge'), current_date - 1, 'sold', 150000)));
select is((select r ->> 'ok' from r1385 where label = 'sold'), 'true', 'the refrigerator is sold');
select is(
  (select count(*)::integer from public.depreciation_rows d
   where d.asset_id = pg_temp.id('fridge') and d.period > date_trunc('month', current_date - 1)),
  0,
  'no month after the disposal is left'
);
select is(
  (select (r -> 'data' -> 'disposal' ->> 'adjusted_basis_minor')::bigint from r1385 where label = 'sold'),
  200000 - (select sum(d.amount_minor) from public.depreciation_rows d where d.asset_id = pg_temp.id('fridge'))::bigint,
  'the adjusted basis is the cost less all depreciation'
);
select is(
  (select (r -> 'data' -> 'disposal' ->> 'gain_minor')::bigint = 150000 - (r -> 'data' -> 'disposal' ->> 'adjusted_basis_minor')::bigint
     and r -> 'data' -> 'disposal' ->> 'recapture_kind' = 'section_1245'
   from r1385 where label = 'sold'),
  true,
  'the gain is the proceeds less the adjusted basis; personal property recaptures under section 1245'
);
select is(
  pg_temp.mcp(format('select public.mcp_update_fixed_asset(%L, %L::uuid, %L::jsonb)', 'f1385-upd-3', pg_temp.id('fridge'),
    '{"name": "Example fridge"}')) -> 'error' ->> 'message',
  'the asset is disposed',
  'a disposed asset is not changed'
);

-- ---------------------------------------------------------------------------------------------
-- 33-36. Refusals.
-- ---------------------------------------------------------------------------------------------
select is(
  pg_temp.mcp(format('select public.mcp_create_fixed_asset(%L, %L, %L, %L::date, %s)',
    'f1385-bad-1', 'Example shed', 'straight_line', '2024-01-01', 100000)) -> 'error' ->> 'code',
  'validation',
  'straight_line needs recovery_years'
);
select is(
  pg_temp.mcp(format('select public.mcp_create_fixed_asset(%L, %L, %L, %L::date, %s, null, 0, %s)',
    'f1385-bad-2', 'Example shed', 'residential_rental', '2024-01-01', 100000, 1000)) -> 'error' ->> 'message',
  'salvage is only for straight_line',
  'salvage is only for straight-line'
);
select is(
  pg_temp.mcp(format('select public.mcp_create_fixed_asset(%L, %L, %L, %L::date, %s, null, %s)',
    'f1385-bad-3', 'Example shed', 'residential_rental', '2024-01-01', 100000, 100000)) -> 'error' ->> 'message',
  'land and salvage must be below the cost basis',
  'land is below the cost'
);
select is(
  pg_temp.mcp(format('select public.mcp_create_fixed_asset(%L, %L, %L, %L::date, %s)',
    'f1385-bad-4', 'Example shed', 'macrs_7', current_date + 10, 100000)) -> 'error' ->> 'message',
  'placed_in_service is after today',
  'an asset is not placed in service in the future'
);

-- ---------------------------------------------------------------------------------------------
-- Review round 1: posted months are never dropped silently.
-- ---------------------------------------------------------------------------------------------
select is(
  pg_temp.mcp(format('select public.mcp_update_fixed_asset(%L, %L::uuid, %L::jsonb)', 'f1385-b1', pg_temp.id('house'),
    jsonb_build_object('prior_depreciation_minor', 400000, 'prior_through', pg_temp.m(2) - 1))) -> 'error' ->> 'message',
  'depreciation is already posted through prior_through',
  'prior_through over posted months is refused, not unposted'
);
insert into r1385 values ('van', pg_temp.mcp(format(
  'select public.mcp_create_fixed_asset(%L, %L, %L, %L::date, %s, %L::uuid)',
  'f1385-van', 'Example van', 'macrs_5', pg_temp.m(26) + 9, 10000000, pg_temp.id('maple'))));
insert into f1385 (label, id) select 'van', (r -> 'data' ->> 'asset_id')::uuid from r1385 where label = 'van';
select is(
  pg_temp.mcp(format('select public.mcp_dispose_fixed_asset(%L, %L::uuid, %L::date, %L, null)',
    'f1385-van-sold', pg_temp.id('van'), pg_temp.m(1) + 14, 'sold')) ->> 'ok',
  'true',
  'a van is sold mid-month last month, after that month was posted'
);
select is(
  (select sum(d.amount_minor)::bigint from public.depreciation_rows d where d.asset_id = pg_temp.id('van')),
  (select sum(b.amount)::bigint from private.fa_base('macrs_5', null, pg_temp.m(26) + 9, 10000000, pg_temp.m(1) + 14) b),
  'its posted months are re-planned: the total is the disposal-year rule''s, not what was posted'
);
select is(
  (select count(*)::integer from public.depreciation_rows d where d.asset_id = pg_temp.id('van') and d.entry_id is null and d.due_date < current_date),
  0,
  'and every month due is posted again at its new amount'
);
select is(
  pg_temp.mcp(format('select public.mcp_undo(%L, %L, %L::uuid)', 'f1385-van-undo', 'fixed_asset_dispose', pg_temp.id('van'))) ->> 'ok',
  'true',
  'undo of the backdated disposal'
);
select is(
  (select count(*)::integer from public.depreciation_rows d
   left join private.fa_base('macrs_5', null, pg_temp.m(26) + 9, 10000000, null) b on b.seq = d.seq
   where d.asset_id = pg_temp.id('van') and d.amount_minor is distinct from b.amount),
  0,
  'puts every month back at its own amount, the re-posted ones too'
);
select is(
  (select count(*)::integer from public.depreciation_rows d where d.asset_id = pg_temp.id('van')),
  (select count(*)::integer from private.fa_base('macrs_5', null, pg_temp.m(26) + 9, 10000000, null)),
  'and every month of the schedule is there again, none left over (FLOW-1389)'
);
select is(
  pg_temp.mcp(format('select public.mcp_update_fixed_asset(%L, %L::uuid, %L::jsonb)', 'f1385-b2c', pg_temp.id('house'),
    '{"cost_basis_minor": 5000001}')) -> 'error' ->> 'message',
  'depreciation already posted is above the new basis',
  'a basis below the depreciation posted is refused, not clamped'
);
select tests.authenticate_as('f1385_other');
select is(
  coalesce(public.mcp_delete_fixed_asset('f1385-other-del', pg_temp.id('house')) ->> 'ok', 'false'),
  'false',
  'another company cannot delete it'
);
reset role;
-- FLOW-1389: another company's owner, with a write token of their own company, reaches none of it.
insert into private.mcp_credentials (user_id, company_id, token_hash, pepper_kid, scope, expires_at)
select tests.get_supabase_uid('f1385_other'), c.id, 'hash-f1385-other-1', 'pepper-1', array['read','write'], now() + interval '90 days'
from public.companies c where c.name = 'Example Bystander Co';
create or replace function pg_temp.mcp_other(p_sql text)
returns jsonb
language plpgsql
set search_path = ''
as $$
declare
  uid uuid := tests.get_supabase_uid('f1385_other');
  tid uuid := (select m.id from private.mcp_credentials m where m.token_hash = 'hash-f1385-other-1');
  result jsonb;
begin
  perform set_config('role', 'authenticated', true);
  perform set_config('request.jwt.claim.sub', uid::text, true);
  perform set_config('request.jwt.claim.role', 'authenticated', true);
  perform set_config('request.jwt.claims', json_build_object('sub', uid, 'role', 'authenticated', 'aal', 'aal1',
    'mcp_tid', tid)::text, true);
  execute p_sql into result;
  reset role;
  perform set_config('request.jwt.claims', '', true);
  perform set_config('request.jwt.claim.sub', '', true);
  return result;
end;
$$;
grant execute on function pg_temp.mcp_other(text) to authenticated, service_role;
select is(
  pg_temp.mcp_other(format('select public.mcp_update_fixed_asset(%L, %L::uuid, %L::jsonb)', 'f1385-other-upd', pg_temp.id('house'),
    '{"name": "Example taken"}')) -> 'error' ->> 'message',
  'asset not found',
  'another company''s owner, with their own write token, cannot change it (FLOW-1389)'
);
select is(
  pg_temp.mcp_other(format('select public.mcp_dispose_fixed_asset(%L, %L::uuid, %L::date, %L, 0)', 'f1385-other-disp', pg_temp.id('house'),
    current_date, 'sold')) -> 'error' ->> 'message',
  'asset not found',
  'nor dispose of it'
);
select is(
  (select name || ':' || coalesce(disposed_on::text, 'active') from public.fixed_assets where id = pg_temp.id('house')),
  'Example Maple House building:active',
  'the asset is as it was, not renamed and not disposed'
);
select is(
  pg_temp.mcp(format('select public.mcp_update_fixed_asset(%L, %L::uuid, %L::jsonb)', 'f1385-own-desc', pg_temp.id('house'),
    '{"description": "Example main building"}')) ->> 'ok',
  'true',
  'while its owner, with their own token, still changes it'
);
-- A viewer of the company, with a write token of their own, writes nothing.
insert into public.company_members (company_id, user_id, role) values (pg_temp.id('company'), tests.get_supabase_uid('f1385_other'), 'viewer');
insert into private.mcp_credentials (user_id, company_id, token_hash, pepper_kid, scope, expires_at)
values (tests.get_supabase_uid('f1385_other'), pg_temp.id('company'), 'hash-f1385-viewer-1', 'pepper-1', array['read','write'], now() + interval '90 days');
select set_config('role', 'authenticated', true),
  set_config('request.jwt.claim.sub', tests.get_supabase_uid('f1385_other')::text, true),
  set_config('request.jwt.claims', json_build_object('sub', tests.get_supabase_uid('f1385_other'), 'role', 'authenticated',
    'aal', 'aal1', 'mcp_tid', (select id from private.mcp_credentials where token_hash = 'hash-f1385-viewer-1'))::text, true);
select is(
  public.mcp_update_fixed_asset('f1385-viewer-upd', pg_temp.id('house'), '{"name": "Example viewer"}'::jsonb) -> 'error' ->> 'code',
  'forbidden',
  'a viewer cannot change an asset'
);
reset role;
select set_config('request.jwt.claims', '', true), set_config('request.jwt.claim.sub', '', true);
delete from private.mcp_credentials where token_hash = 'hash-f1385-viewer-1';
delete from public.company_members where user_id = tests.get_supabase_uid('f1385_other');
select is(
  (pg_temp.mcp(format('select public.mcp_get_fixed_asset(%L::uuid)', pg_temp.id('house'))) ->> 'unadopted_manual_minor')::bigint,
  0::bigint,
  'no depreciation booked by hand is waiting to be adopted'
);

-- ---------------------------------------------------------------------------------------------
-- 37-40. Reads, delete and undo.
-- ---------------------------------------------------------------------------------------------
select is(
  jsonb_array_length(pg_temp.mcp('select public.mcp_list_fixed_assets(null, null)') -> 'assets'),
  3,
  'list_fixed_assets lists all three'
);
select tests.authenticate_as('f1385_other');
select is(public.mcp_get_fixed_asset(pg_temp.id('house')), null, 'another company reads none of it');
reset role;
select is(
  (pg_temp.mcp(format('select public.mcp_delete_fixed_asset(%L, %L::uuid)', 'f1385-del', pg_temp.id('house'))) -> 'data' ->> 'entries_removed')::integer,
  14,
  'delete removes the asset and its posted entries'
);
select is(
  pg_temp.mcp(format('select public.mcp_undo(%L, %L, %L::uuid)', 'f1385-undo-del', 'fixed_asset_delete', pg_temp.id('house'))) ->> 'ok',
  'true',
  'undo puts it back'
);
select is(
  (select count(*)::integer from public.depreciation_rows d where d.asset_id = pg_temp.id('house') and d.entry_id is not null),
  14,
  'and posts the due months again'
);

-- A closed period: a posted month in it is never removed.
select is(
  pg_temp.mcp(format('select public.mcp_set_books_closed_through(%L, %L::date)', 'f1385-close', pg_temp.m(1) - 1)) ->> 'ok',
  'true',
  'the books close through the end of the month before last'
);
select is(
  pg_temp.mcp(format('select public.mcp_delete_fixed_asset(%L, %L::uuid)', 'f1385-del-closed', pg_temp.id('house'))) -> 'error' ->> 'message',
  'the books are closed through ' || to_char(pg_temp.m(1) - 1, 'YYYY-MM-DD'),
  'deleting an asset with posted months in the closed period is refused'
);
select is(
  pg_temp.mcp(format('select public.mcp_dispose_fixed_asset(%L, %L::uuid, %L::date, %L, 0)', 'f1385-disp-closed', pg_temp.id('house'),
    pg_temp.m(4) + 9, 'sold')) -> 'error' ->> 'message',
  'the books are closed through ' || to_char(pg_temp.m(1) - 1, 'YYYY-MM-DD'),
  'a disposal that would drop posted months in the closed period is refused (FLOW-1389)'
);
insert into r1385 values ('desk', pg_temp.mcp(format(
  'select public.mcp_create_fixed_asset(%L, %L, %L, %L::date, %s, %L::uuid)',
  'f1385-desk', 'Example desk', 'macrs_7', current_date, 100000, pg_temp.id('maple'))));
select is(
  pg_temp.mcp(format('select public.mcp_update_fixed_asset(%L, %L::uuid, %L::jsonb)', 'f1385-upd-closed',
    (select (r -> 'data' ->> 'asset_id')::uuid from r1385 where label = 'desk'),
    jsonb_build_object('placed_in_service', pg_temp.m(6) + 1))) -> 'error' ->> 'message',
  'the books are closed through ' || to_char(pg_temp.m(1) - 1, 'YYYY-MM-DD'),
  'so is a change that would post months in it'
);

-- FLOW-1389. A posted month's entry keeps its description.
select is(
  pg_temp.mcp(format('select public.mcp_update_journal_entry(%L, %L::uuid, %L, %L, null, %L)', 'f1385-je-desc',
    (select d.entry_id from public.depreciation_rows d where d.asset_id = pg_temp.id('fridge') and d.entry_id is not null
     order by d.seq desc limit 1), '1', 'Example rename', 'Example renamed month')) -> 'error' ->> 'message',
  'the entry belongs to a depreciation schedule',
  'update_journal_entry refuses a depreciation month''s entry'
);
select set_config('request.jwt.claim.sub', tests.get_supabase_uid('f1385_owner')::text, true),
  set_config('request.jwt.claims', json_build_object('sub', tests.get_supabase_uid('f1385_owner'), 'role', 'authenticated')::text, true);
select throws_ok(
  format('update public.transactions set description = %L where id = %L', 'Example renamed month',
    (select d.entry_id from public.depreciation_rows d where d.asset_id = pg_temp.id('fridge') and d.entry_id is not null
     order by d.seq desc limit 1)),
  'P0001', 'the entry belongs to a depreciation schedule',
  'and a person cannot rename it another way'
);
select set_config('request.jwt.claims', '', true), set_config('request.jwt.claim.sub', '', true);

-- FLOW-1389. The close names what holds a month, and a statement timeout is a retry.
select is(
  private.mcp_refused('a due depreciation month is not posted yet: the daily job posts it at 00:47 UTC') -> 'error' ->> 'message',
  'a due depreciation month is not posted yet: the daily job posts it at 00:47 UTC',
  'the close''s refusal says the daily job posts the month'
);
select is(
  (select count(*)::integer from pg_proc p
   where p.oid in ('public.mcp_create_fixed_asset(text,text,text,date,bigint,uuid,bigint,bigint,numeric,uuid,bigint,date,text,text)'::regprocedure,
     'public.mcp_update_fixed_asset(text,uuid,jsonb)'::regprocedure, 'public.mcp_dispose_fixed_asset(text,uuid,date,text,bigint)'::regprocedure,
     'public.mcp_delete_fixed_asset(text,uuid)'::regprocedure,
     'public.mcp_start_reconciliation(text,text,date,bigint,bigint,boolean)'::regprocedure,
     'public.mcp_clear_reconciliation_lines(text,uuid,uuid[],boolean)'::regprocedure,
     'public.mcp_set_reconciliation(text,uuid,text,text)'::regprocedure)
     and position('lock_not_available or query_canceled then' in pg_get_functiondef(p.oid)) > 0),
  7,
  'the seven fixed-asset and reconciliation writes answer a statement timeout as unavailable, not a stored refusal'
);

select * from finish();
rollback;
