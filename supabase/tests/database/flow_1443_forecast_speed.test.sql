-- FLOW-1443 (20261213203012_flow_1443_forecast_speed.sql): the forecasts, loan_outlooks and the recurring charges read
-- the escrow ahead and the loan parts once, and answer what they answered. The recurring charges' amounts and loan flags
-- are FLOW-1439's, the outlooks' escrow ahead is FLOW-1435's; the forecasts' own answers are pinned by their vectors.
-- Invented data only. Amounts are agorot.

begin;

select plan(17);

do $users$
begin
  perform tests.create_supabase_user('f1443_owner', 'f1443-owner@example.com');
end
$users$;

create temp table f1443 (label text primary key, id uuid);
grant all on f1443 to authenticated, service_role;
create temp table f1443_out (label text primary key, body jsonb);
grant all on f1443_out to authenticated, service_role;

create or replace function pg_temp.id(p_label text)
returns uuid
language sql
as $$ select id from pg_temp.f1443 where label = p_label; $$;
grant execute on function pg_temp.id(text) to authenticated, service_role;

-- A charge as recurring_charges gives it on p_today: whether it pays a loan, and its usual amount (signed).
create or replace function pg_temp.charge(p_party text, p_today date)
returns text
language sql
as $$
  select c.pays_loan::text || '/' || c.typical_amount_minor
  from private.recurring_charges(pg_temp.id('co'), p_today, true, false) c
  where c.party_id = pg_temp.id(p_party);
$$;

-- A loan's next payment as loan_outlooks gives it: its escrow, and its amount with that escrow.
create or replace function pg_temp.next_payment(p_loan text, p_today date)
returns text
language sql
as $$
  select (o->'next'->>'escrow_minor') || '/' || (o->'next'->>'amount_minor')
  from jsonb_array_elements(public.loan_outlooks(p_today)) o
  where o->>'loan_id' = pg_temp.id(p_loan)::text;
$$;
grant execute on function pg_temp.next_payment(text, date) to authenticated;

insert into f1443 (label, id) values ('co', tests.fixture_company('f1443_owner', 'Example Forecast Speed LLC'));
insert into f1443 (label, id) values
  ('elm', tests.fixture_project(pg_temp.id('co'), 'Elm House')),
  ('oak', tests.fixture_project(pg_temp.id('co'), 'Oak House')),
  ('pine', tests.fixture_project(pg_temp.id('co'), 'Pine House')),
  ('utilities', tests.fixture_category(pg_temp.id('co'), 'Utilities'));

-- maple services Elm's loan; aspen Oak's loan; birch is a utility; cedar services Pine's two loans.
insert into public.suppliers (company_id, name)
select pg_temp.id('co'), n from unnest(array['Maple Servicing', 'Aspen Lending', 'Birch Water', 'Cedar Servicing']) n;
insert into f1443 (label, id)
select lower(split_part(s.name, ' ', 1)), s.id from public.suppliers s where s.company_id = pg_temp.id('co');

insert into public.loans (company_id, name, principal_minor, annual_rate_ppm, term_months, start_date, payment_minor,
  escrow_minor, currency, project_id)
values
  (pg_temp.id('co'), 'Elm mortgage', 10000000, 60000, 360, '2026-08-01', 200000, 60000, 'ILS', pg_temp.id('elm')),
  (pg_temp.id('co'), 'Oak mortgage', 10000000, 60000, 360, '2026-08-01', 200000, 60000, 'ILS', pg_temp.id('oak')),
  (pg_temp.id('co'), 'Pine first', 10000000, 60000, 360, '2026-08-01', 200000, 60000, 'ILS', pg_temp.id('pine')),
  (pg_temp.id('co'), 'Pine second', 10000000, 60000, 360, '2026-08-01', 200000, 60000, 'ILS', pg_temp.id('pine'));
insert into f1443 select 'elm_loan', id from public.loans where name = 'Elm mortgage';
insert into f1443 select 'oak_loan', id from public.loans where name = 'Oak mortgage';
insert into f1443 select 'pine_a', id from public.loans where name = 'Pine first';
insert into f1443 select 'pine_b', id from public.loans where name = 'Pine second';

create temp table f1443_lines (label text, party text, project text, loan text, doc_date date, amount bigint);
insert into f1443_lines values
  ('maple_08', 'maple', 'elm', 'elm_loan', '2026-08-06', 200000),
  ('maple_09', 'maple', 'elm', 'elm_loan', '2026-09-06', 205000),
  ('maple_10', 'maple', 'elm', 'elm_loan', '2026-10-06', 205000),
  ('maple_11', 'maple', 'elm', 'elm_loan', '2026-11-06', 205000),
  ('aspen_08', 'aspen', 'oak', 'oak_loan', '2026-08-05', 205000),
  ('aspen_09', 'aspen', 'oak', 'oak_loan', '2026-09-05', 205000),
  ('aspen_10', 'aspen', 'oak', 'oak_loan', '2026-10-05', 205000),
  ('aspen_11', 'aspen', 'oak', 'oak_loan', '2026-11-05', 205000),
  ('birch_08', 'birch', 'elm', null, '2026-08-03', 12000),
  ('birch_09', 'birch', 'elm', null, '2026-09-03', 12000),
  ('birch_10', 'birch', 'elm', null, '2026-10-03', 12000),
  ('birch_11', 'birch', 'elm', null, '2026-11-03', 12000),
  ('cedar_a08', 'cedar', 'pine', 'pine_a', '2026-08-07', 205000),
  ('cedar_a09', 'cedar', 'pine', 'pine_a', '2026-09-07', 205000),
  ('cedar_a10', 'cedar', 'pine', 'pine_a', '2026-10-07', 205000),
  ('cedar_a11', 'cedar', 'pine', 'pine_a', '2026-11-07', 205000),
  ('cedar_b08', 'cedar', 'pine', 'pine_b', '2026-08-08', 205000),
  ('cedar_b09', 'cedar', 'pine', 'pine_b', '2026-09-08', 205000),
  ('cedar_b10', 'cedar', 'pine', 'pine_b', '2026-10-08', 205000),
  ('cedar_b11', 'cedar', 'pine', 'pine_b', '2026-11-08', 205000);

insert into f1443 (label, id)
select l.label, tests.fixture_line(pg_temp.id('co'), 'f1443:' || l.label, l.amount, 'expense', pg_temp.id(l.project),
  pg_temp.id('utilities'), l.doc_date)
from f1443_lines l;
update public.transactions t set supplier_id = pg_temp.id(l.party)
from f1443_lines l where t.id = pg_temp.id(l.label);

-- Each loan payment: interest 80000, principal 60000, escrow 60000, and the rest a fee.
select tests.loan_split(pg_temp.id(l.label), pg_temp.id(l.loan), jsonb_build_array(
  jsonb_build_object('part', 'interest', 'amount_minor', 80000, 'scheduled_minor', 80000,
    'category_id', (select c.id from public.categories c where c.company_id = pg_temp.id('co') and c.kind = 'expense'
      and c.name = 'ריבית משכנתא')),
  jsonb_build_object('part', 'escrow', 'amount_minor', l.amount - 140000, 'scheduled_minor', 60000,
    'category_id', (select c.id from public.categories c where c.company_id = pg_temp.id('co') and c.kind = 'expense'
      and c.name = 'מסים וביטוח')),
  jsonb_build_object('part', 'principal', 'amount_minor', 60000, 'scheduled_minor', 60000,
    'category_id', (select c.id from public.categories c where c.company_id = pg_temp.id('co') and c.kind = 'expense'
      and c.name = 'תשלומי הלוואה'))))
from f1443_lines l
where l.loan is not null;

-- 1. The recurring charges: the loan flag and the usual amount of each kind of charge (the loan parts read once).
select is(pg_temp.charge('maple', '2026-11-20'), 'true/-200000',
  'a monthly charge that pays an open loan expects the schedule''s payment, not the median (205000)');
select is(pg_temp.charge('aspen', '2026-11-20'), 'true/-200000', 'so does another loan''s charge');
select is(pg_temp.charge('birch', '2026-11-20'), 'false/-12000', 'a charge that pays no loan keeps its median and is no loan charge');
select is(pg_temp.charge('cedar', '2026-11-20'), 'true/-410000',
  'a servicer paid for two loans in a month keeps its computed amount, and is a loan charge');

-- 2. An escrow change from December 1st (60000 to 84000) reaches the charge from December, and the outlook ahead.
select tests.authenticate_as('f1443_owner');
select ok(public.save_loan_payment_change(pg_temp.id('elm_loan'), '2026-12-01', 84000, 'Escrow analysis') is not null,
  'the owner dates an escrow change from December');
select is(pg_temp.next_payment('elm_loan', '2026-11-20'), '84000/224000',
  'the Loans list''s next payment (due 2026-12-01) carries the new escrow, once, in both its fields');
select is(pg_temp.next_payment('pine_a', '2026-11-20'), '60000/200000',
  'a loan with no change carries its own escrow');
select ok(public.company_forecast(array['2026-12'], 'totals', '2026-11-20') is not null, 'the company forecast reads');
select ok(public.project_forecast(pg_temp.id('elm'), '2026-12', '2026-11-20') is not null, 'the project forecast reads');
-- FLOW-1443 reads the escrow ahead once per loan. The December change must still reach both forecasts,
-- and a change dated after the next due date must not.
select is(
  (select r ->> 'minor'
   from jsonb_array_elements(public.company_forecast(array['2026-12'], 'rows', '2026-11-20') -> 'months' -> 0 -> 'parts') p,
        jsonb_array_elements(p -> 'rows') r
   where p ->> 'project_id' = pg_temp.id('elm')::text and r ->> 'kind' = 'loan' and r ->> 'name' = 'מסים וביטוח'),
  '-84000', 'December''s company forecast carries the new escrow once');
select is(
  (select r ->> 'minor'
   from jsonb_array_elements(public.company_forecast(array['2026-11'], 'rows', '2026-10-20') -> 'months' -> 0 -> 'parts') p,
        jsonb_array_elements(p -> 'rows') r
   where p ->> 'project_id' = pg_temp.id('elm')::text and r ->> 'kind' = 'loan' and r ->> 'name' = 'מסים וביטוח'),
  '-60000', 'November''s company forecast keeps the escrow in force then');
select is(
  (select r ->> 'minor'
   from jsonb_array_elements(public.project_forecast(pg_temp.id('elm'), '2026-12', '2026-11-20') -> 'rows') r
   where r ->> 'kind' = 'loan' and r ->> 'name' = 'מסים וביטוח'),
  '-84000', 'December''s project forecast carries the same new escrow');
select ok(public.save_loan_payment_change(pg_temp.id('oak_loan'), '2027-01-01', 84000, 'Later letter') is not null,
  'Oak dates a change from January');
select is(pg_temp.next_payment('oak_loan', '2026-11-20'), '60000/200000',
  'a change after the next due date leaves that payment''s escrow as it was');
select tests.clear_authentication();
reset role;
select is(pg_temp.charge('maple', '2026-12-09'), 'true/-224000', 'December: the charge expects the new payment');
select is(pg_temp.charge('maple', '2026-11-20'), 'true/-200000', 'November keeps the payment in force then');

-- 3. A closed loan's charge keeps its median; it is still a loan charge.
update public.loans set status = 'closed', closed_on = '2026-11-30' where id = pg_temp.id('oak_loan');
select is(pg_temp.charge('aspen', '2026-11-20'), 'true/-205000', 'a closed loan''s charge keeps the median');

select * from finish();
rollback;
