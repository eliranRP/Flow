-- FLOW-1446 matching the acceptance file and the name and guard cases leave open: a cross-month
-- group paid by a refund-category part, three bills paid by one refund-category sum, a numbered
-- bill category with extra spaces, the general name החזר הוצאות מהשוכרים, a payment one day
-- before the one-month window, and list_utility_income naming the bill a refund-category line paid.
-- Invented names, ids and @example.com emails only. Amounts are cents.

begin;

select plan(12);

select tests.create_supabase_user('umatch_owner', 'umatch-owner@example.com');

create temp table um (label text primary key, id uuid);
grant all on um to authenticated;
create function pg_temp.umid(p_label text) returns uuid language sql as $$ select id from pg_temp.um where label = p_label; $$;
grant execute on function pg_temp.umid(text) to authenticated;

insert into um (label, id) values ('co', tests.fixture_company('umatch_owner', 'Example Refund Match Books'));
insert into um (label, id) values
  ('bills', tests.fixture_category(pg_temp.umid('co'), 'חשבונות')),
  ('water', tests.fixture_category(pg_temp.umid('co'), 'מים וביוב')),
  ('water_spaced', tests.fixture_category(pg_temp.umid('co'), '12  מים וביוב')),
  ('rent', tests.fixture_category(pg_temp.umid('co'), 'הכנסות שכירות', 'income')),
  ('water_back', tests.fixture_category(pg_temp.umid('co'), 'החזר מים וביוב', 'income')),
  ('water_backs', tests.fixture_category(pg_temp.umid('co'), 'החזרי מים וביוב', 'income')),
  ('general_me', tests.fixture_category(pg_temp.umid('co'), 'החזר הוצאות מהשוכרים', 'income')),
  ('oak', tests.fixture_project(pg_temp.umid('co'), 'Example Oak House')),
  ('fir', tests.fixture_project(pg_temp.umid('co'), 'Example Fir House')),
  ('elm', tests.fixture_project(pg_temp.umid('co'), 'Example Elm House')),
  ('pine', tests.fixture_project(pg_temp.umid('co'), 'Example Pine House')),
  ('hazel', tests.fixture_project(pg_temp.umid('co'), 'Example Hazel House')),
  ('ash', tests.fixture_project(pg_temp.umid('co'), 'Example Ash House'));
update public.categories set parent_id = pg_temp.umid('bills')
where id in (pg_temp.umid('water'), pg_temp.umid('water_spaced'));
with made as (
  insert into public.suppliers (company_id, name) values (pg_temp.umid('co'), 'Example Water Co') returning id
)
insert into um (label, id) select 'waterco', id from made;

-- label, direction, category, project, date, amount. As of 2026-12-24.
create temp table um_lines (label text, direction text, category text, project text, doc_date date, amount bigint);
insert into um_lines values
  -- Oak: two September bills and an October one, paid by a refund-category part of the October rent.
  ('oa', 'expense', 'water', 'oak', '2026-09-04', 5000),
  ('ob', 'expense', 'water', 'oak', '2026-09-22', 6000),
  ('oc', 'expense', 'water', 'oak', '2026-10-06', 4000),
  ('orent', 'income', 'rent', 'oak', '2026-10-07', 165000),
  -- Fir: three bills of one month, one refund-category payment of their sum.
  ('fa', 'expense', 'water', 'fir', '2026-10-01', 3000),
  ('fb', 'expense', 'water', 'fir', '2026-10-03', 4000),
  ('fc', 'expense', 'water', 'fir', '2026-10-05', 5000),
  ('fpay', 'income', 'water_backs', 'fir', '2026-10-08', 12000),
  -- Elm: a numbered bill category with extra spaces still pairs with the plain refund name.
  ('ew', 'expense', 'water_spaced', 'elm', '2026-10-05', 16200),
  ('ewpay', 'income', 'water_back', 'elm', '2026-10-09', 16200),
  -- Pine: the general name with מהשוכרים.
  ('pw', 'expense', 'water', 'pine', '2026-10-06', 7100),
  ('pwpay', 'income', 'general_me', 'pine', '2026-10-12', 7100),
  -- Hazel: a refund-category payment one day before the bill's one-month window.
  ('hw', 'expense', 'water', 'hazel', '2026-11-20', 4300),
  ('hpay', 'income', 'water_back', 'hazel', '2026-10-19', 4300),
  -- Ash: a standalone refund-category line, for the income list.
  ('aw', 'expense', 'water', 'ash', '2026-10-05', 16200),
  ('awpay', 'income', 'water_back', 'ash', '2026-10-09', 16200);
insert into um (label, id)
select l.label, tests.fixture_line(pg_temp.umid('co'), 'um:' || l.label, l.amount, l.direction,
  pg_temp.umid(l.project), pg_temp.umid(l.category), l.doc_date)
from um_lines l;
update public.transactions t set supplier_id = pg_temp.umid('waterco')
from um_lines l where t.id = pg_temp.umid(l.label) and l.direction = 'expense';
select tests.line_split(pg_temp.umid('orent'), jsonb_build_array(
  jsonb_build_object('category_id', pg_temp.umid('rent'), 'project_id', null, 'amount_minor', 150000, 'gross_up', false),
  jsonb_build_object('category_id', pg_temp.umid('water_back'), 'project_id', null, 'amount_minor', 15000, 'gross_up', false)));

create temp table um_rows as select * from private.utility_refund_rows(pg_temp.umid('co'), '2026-12-24');
create function pg_temp.got(p_label text) returns text language sql as $$
  select r.state || ':' || coalesce(r.source, '-') || ':' || coalesce((select label from pg_temp.um where id = r.payment_id), '-')
  from pg_temp.um_rows r where r.bill_id = pg_temp.umid(p_label);
$$;

select is(
  (select string_agg(state || ':' || coalesce(source, '-') || ':' || coalesce(rule::text, '-'), ' ' order by doc_date)
   from um_rows where bill_id in (pg_temp.umid('oa'), pg_temp.umid('ob'), pg_temp.umid('oc'))),
  'refunded:auto:2 refunded:auto:2 refunded:auto:2',
  'a refund-category part refunds two September bills and an October one: an exact sum across months');
select is(
  (select count(distinct payment_id) from um_rows
   where bill_id in (pg_temp.umid('oa'), pg_temp.umid('ob'), pg_temp.umid('oc'))
     and payment_id = pg_temp.umid('orent')),
  1::bigint, 'their payment is the split rent line');
select is(pg_temp.got('fa'), 'refunded:auto:fpay', 'three bills of one category are refunded by their sum in the refund category');
select is(pg_temp.got('fb'), 'refunded:auto:fpay', 'and the second bill of that group too');
select is(pg_temp.got('fc'), 'refunded:auto:fpay', 'and the third');
select is(pg_temp.got('ew'), 'refunded:auto:ewpay', 'a numbered bill category with extra spaces still pairs with החזר and the name');
select is(pg_temp.got('pw'), 'refunded:auto:pwpay', 'the general category החזר הוצאות מהשוכרים refunds the bill');
select is(pg_temp.got('hw'), 'not_refunded:-:-', 'a refund-category payment one day before the one-month window does not');
select is(pg_temp.got('aw'), 'refunded:auto:awpay', 'a standalone refund-category line refunds the bill');

select tests.authenticate_as('umatch_owner');
select is(
  (select string_agg(b->>'bill_transaction_id', ' ')
   from jsonb_array_elements(public.list_utility_income(pg_temp.umid('aw'), 2, '2026-12-24')->'lines') l,
        jsonb_array_elements(l->'refunded_bills') b
   where (l->>'transaction_id')::uuid = pg_temp.umid('awpay')),
  pg_temp.umid('aw')::text,
  'list_utility_income names the bill a refund-category line paid');
reset role;
select is(private.utility_wrong_category(pg_temp.umid('co'), pg_temp.umid('pwpay'), pg_temp.umid('water')), false,
  'the general מהשוכרים category raises no wrong-category note');
select is(private.utility_wrong_category(pg_temp.umid('co'), pg_temp.umid('awpay'), pg_temp.umid('water')), false,
  'nor does the bill''s own refund category');

select * from finish();
rollback;
