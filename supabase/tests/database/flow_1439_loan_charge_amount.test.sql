-- FLOW-1439 (decision 0283). A monthly recurring charge that pays an open loan expects the loan's payment due that
-- month (principal and interest plus the escrow in force), not the median of what the bank took; an escrow change
-- from December moves it from December, and November keeps the payment then. The owner's usual amount wins; a
-- closed loan, and a charge that pays no loan, keep the median. Invented data only. Amounts are agorot.

begin;

select plan(11);

do $users$
begin
  perform tests.create_supabase_user('lc_owner', 'lc-owner@example.com');
end
$users$;

create temp table lc (label text primary key, id uuid);
grant all on lc to authenticated, service_role;

create or replace function pg_temp.id(p_label text)
returns uuid
language sql
as $$ select id from pg_temp.lc where label = p_label; $$;
grant execute on function pg_temp.id(text) to authenticated, service_role;

-- The charge's usual amount (signed) as recurring_parties gives it on p_today.
create or replace function pg_temp.usual(p_party text, p_today date)
returns bigint
language sql
as $$
  select typical_amount_minor from private.recurring_parties(pg_temp.id('co'), p_today)
  where party_id = pg_temp.id(p_party);
$$;
create or replace function pg_temp.source(p_party text, p_today date)
returns text
language sql
as $$
  select typical_amount_source from private.recurring_parties(pg_temp.id('co'), p_today)
  where party_id = pg_temp.id(p_party);
$$;

insert into lc (label, id) values ('co', tests.fixture_company('lc_owner', 'Example Loan Charge LLC'));
insert into lc (label, id) values
  ('elm', tests.fixture_project(pg_temp.id('co'), 'Elm House')),
  ('oak', tests.fixture_project(pg_temp.id('co'), 'Oak House')),
  ('pine', tests.fixture_project(pg_temp.id('co'), 'Pine House')),
  ('utilities', tests.fixture_category(pg_temp.id('co'), 'Utilities'));

-- maple services Elm's open loan; aspen paid Oak's loan, now closed; birch is a utility; cedar services Pine's two loans.
insert into public.suppliers (company_id, name)
select pg_temp.id('co'), n from unnest(array['Maple Servicing', 'Aspen Lending', 'Birch Water', 'Cedar Servicing']) n;
insert into lc (label, id)
select lower(split_part(s.name, ' ', 1)), s.id from public.suppliers s where s.company_id = pg_temp.id('co');

insert into public.loans (company_id, name, principal_minor, annual_rate_ppm, term_months, start_date, payment_minor,
  escrow_minor, currency, project_id)
values
  (pg_temp.id('co'), 'Elm mortgage', 10000000, 60000, 360, '2026-08-01', 200000, 60000, 'ILS', pg_temp.id('elm')),
  (pg_temp.id('co'), 'Oak mortgage', 10000000, 60000, 360, '2026-08-01', 200000, 60000, 'ILS', pg_temp.id('oak')),
  (pg_temp.id('co'), 'Pine first', 10000000, 60000, 360, '2026-08-01', 200000, 60000, 'ILS', pg_temp.id('pine')),
  (pg_temp.id('co'), 'Pine second', 10000000, 60000, 360, '2026-08-01', 200000, 60000, 'ILS', pg_temp.id('pine'));
insert into lc select 'elm_loan', id from public.loans where name = 'Elm mortgage';
insert into lc select 'oak_loan', id from public.loans where name = 'Oak mortgage';
insert into lc select 'pine_a', id from public.loans where name = 'Pine first';
insert into lc select 'pine_b', id from public.loans where name = 'Pine second';

-- label, party, project, loan, date, amount (the bank's, positive). Maple's payments carried a 5000 late fee in
-- September to November, so their median (205000) is not the schedule's 200000.
create temp table lc_lines (label text, party text, project text, loan text, doc_date date, amount bigint);
insert into lc_lines values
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

insert into lc (label, id)
select l.label, tests.fixture_line(pg_temp.id('co'), 'lc:' || l.label, l.amount, 'expense', pg_temp.id(l.project),
  pg_temp.id('utilities'), l.doc_date)
from lc_lines l;
update public.transactions t set supplier_id = pg_temp.id(l.party)
from lc_lines l where t.id = pg_temp.id(l.label);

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
from lc_lines l
where l.loan is not null;

-- 1. The schedule's payment, not the median.
select is(pg_temp.usual('maple', '2026-11-20'), -200000::bigint,
  'November: the loan''s charge expects the schedule''s payment (200000), not the median of what the bank took');
select is(pg_temp.source('maple', '2026-11-20'), 'computed', 'and it is not the owner''s amount');
select is(pg_temp.usual('birch', '2026-11-20'), -12000::bigint, 'a charge that pays no loan keeps its median');
select is(pg_temp.usual('cedar', '2026-11-20'), -410000::bigint,
  'a servicer paid for two loans in a month keeps its computed amount, not one loan''s payment');

-- 2. An escrow change from December 1st (60000 to 84000).
select tests.authenticate_as('lc_owner');
select ok(public.save_loan_payment_change(pg_temp.id('elm_loan'), '2026-12-01', 84000, 'Escrow analysis') is not null,
  'the owner dates an escrow change from December');
select tests.clear_authentication();
reset role;
select is(pg_temp.usual('maple', '2026-12-09'), -224000::bigint,
  'December: the charge expects the new payment, with no usual amount typed');
select is(pg_temp.usual('maple', '2026-11-20'), -200000::bigint, 'November keeps the payment in force then');

-- 3. The payment arrives at the new amount: no amount change is listed for it.
insert into lc (label, id) values ('maple_12', tests.fixture_line(pg_temp.id('co'), 'lc:maple_12', 224000, 'expense',
  pg_temp.id('elm'), pg_temp.id('utilities'), '2026-12-06'));
update public.transactions set supplier_id = pg_temp.id('maple') where id = pg_temp.id('maple_12');
create temp table lc_changes (j jsonb);
grant all on lc_changes to authenticated;
select tests.authenticate_as('lc_owner');
insert into lc_changes select public.recurring_amount_changes('2026-12-09');
select tests.clear_authentication();
reset role;
select ok(
  not exists (select 1 from lc_changes, jsonb_array_elements(j) e where e->>'party_id' = pg_temp.id('maple')::text),
  'a payment at the schedule''s new amount is not an amount change'
);

-- 4. The owner's amount wins.
select private.write_recurring_override(pg_temp.id('co'), 'expense', pg_temp.id('maple'), 'ILS',
  pg_temp.id('elm'), 'amount', to_jsonb(230000));
select is(pg_temp.usual('maple', '2026-12-09'), -230000::bigint, 'the owner''s usual amount still wins');
select is(pg_temp.source('maple', '2026-12-09'), 'owner', 'as the owner''s');

-- 5. A closed loan's charge keeps its median.
update public.loans set status = 'closed', closed_on = '2026-11-30' where id = pg_temp.id('oak_loan');
select is(pg_temp.usual('aspen', '2026-11-20'), -205000::bigint, 'a closed loan''s charge keeps the median');

select * from finish();
rollback;
