-- FLOW-1446 edges the acceptance file and the first edge file do not cover: a singular general
-- refund category, a near-miss general name, extra spaces and a leading number on the specific
-- refund name, an expense category named like a refund, a pending or void payment in the refund
-- category, and an owner-matched bill that takes the general part so a sibling part stays whole.
-- Invented names, ids and @example.com emails only. Amounts are cents.

begin;

select plan(12);

select tests.create_supabase_user('um_owner', 'um-owner@example.com');

create temp table um (label text primary key, id uuid);
grant all on um to authenticated;
create function pg_temp.umid(p_label text) returns uuid language sql as $$ select id from pg_temp.um where label = p_label; $$;
grant execute on function pg_temp.umid(text) to authenticated;

insert into um (label, id) values ('co', tests.fixture_company('um_owner', 'Example Refund More Books'));
insert into um (label, id) values
  ('bills', tests.fixture_category(pg_temp.umid('co'), '12 חשבונות שוטפים')),
  ('water', tests.fixture_category(pg_temp.umid('co'), 'מים וביוב')),
  ('power', tests.fixture_category(pg_temp.umid('co'), 'חשמל')),
  ('rent', tests.fixture_category(pg_temp.umid('co'), 'הכנסות שכירות', 'income')),
  ('general_one', tests.fixture_category(pg_temp.umid('co'), 'החזר הוצאות משוכרים', 'income')),
  ('general_miss', tests.fixture_category(pg_temp.umid('co'), 'החזרי הוצאות לשוכרים', 'income')),
  ('water_spaced', tests.fixture_category(pg_temp.umid('co'), 'החזר  מים וביוב', 'income')),
  ('water_numbered', tests.fixture_category(pg_temp.umid('co'), '3 החזר מים וביוב', 'income')),
  ('water_expense_back', tests.fixture_category(pg_temp.umid('co'), 'החזר מים וביוב')),
  ('water_back', tests.fixture_category(pg_temp.umid('co'), 'החזר מים וביוב', 'income')),
  ('general', tests.fixture_category(pg_temp.umid('co'), 'החזרי הוצאות משוכרים', 'income')),
  ('pine', tests.fixture_project(pg_temp.umid('co'), 'Example Pine House')),
  ('elm', tests.fixture_project(pg_temp.umid('co'), 'Example Elm House')),
  ('oak', tests.fixture_project(pg_temp.umid('co'), 'Example Oak House')),
  ('ash', tests.fixture_project(pg_temp.umid('co'), 'Example Ash House')),
  ('fir', tests.fixture_project(pg_temp.umid('co'), 'Example Fir House')),
  ('yew', tests.fixture_project(pg_temp.umid('co'), 'Example Yew House')),
  ('hazel', tests.fixture_project(pg_temp.umid('co'), 'Example Hazel House')),
  ('ivy', tests.fixture_project(pg_temp.umid('co'), 'Example Ivy House'));
update public.categories set parent_id = pg_temp.umid('bills')
where id in (pg_temp.umid('water'), pg_temp.umid('power'));
with made as (
  insert into public.suppliers (company_id, name) values (pg_temp.umid('co'), 'Example Utility Co') returning id
)
insert into um (label, id) select 'utilco', id from made;

-- Posted lines. As of 2026-12-24.
create temp table um_lines (label text, direction text, category text, project text, doc_date date, amount bigint);
insert into um_lines values
  -- Pine: the singular general category.
  ('pw', 'expense', 'water', 'pine', '2026-10-05', 16200),
  ('pwpay', 'income', 'general_one', 'pine', '2026-10-09', 16200),
  -- Elm: a near-miss general name is not a refund category.
  ('ew', 'expense', 'water', 'elm', '2026-10-05', 7100),
  ('ewpay', 'income', 'general_miss', 'elm', '2026-10-09', 7100),
  -- Oak: extra spaces in the specific refund name still pair.
  ('ow', 'expense', 'water', 'oak', '2026-10-05', 5400),
  ('owpay', 'income', 'water_spaced', 'oak', '2026-10-09', 5400),
  -- Ash: a leading number on the specific refund name is ignored.
  ('aw', 'expense', 'water', 'ash', '2026-10-05', 4300),
  ('awpay', 'income', 'water_numbered', 'ash', '2026-10-09', 4300),
  -- Fir: an expense category named like the refund does not count.
  ('fw', 'expense', 'water', 'fir', '2026-10-05', 3900),
  ('fwpay', 'income', 'water_expense_back', 'fir', '2026-10-09', 3900),
  -- Hazel: a pending payment in the refund category does not count.
  ('hw', 'expense', 'water', 'hazel', '2026-10-05', 2800),
  -- Yew: a void payment in the refund category does not count.
  ('yw', 'expense', 'water', 'yew', '2026-10-05', 2600),
  -- Ivy: the owner matched the 5000 bill; the payment has that amount only in the general
  -- category, and a 4000 water-refund part that must still refund the other bill.
  ('ia', 'expense', 'water', 'ivy', '2026-10-01', 5000),
  ('ib', 'expense', 'water', 'ivy', '2026-10-03', 4000),
  ('irent', 'income', 'rent', 'ivy', '2026-10-08', 109000);
insert into um (label, id)
select l.label, tests.fixture_line(pg_temp.umid('co'), 'um:' || l.label, l.amount, l.direction,
  pg_temp.umid(l.project), pg_temp.umid(l.category), l.doc_date)
from um_lines l;
update public.transactions t set supplier_id = pg_temp.umid('utilco')
from um_lines l where t.id = pg_temp.umid(l.label) and l.direction = 'expense';

insert into um (label, id) values
  ('hpay', tests.fixture_line(pg_temp.umid('co'), 'um:hpay', 2800, 'income',
    pg_temp.umid('hazel'), pg_temp.umid('water_back'), '2026-10-09', 'ILS', 'pending')),
  ('ypay', tests.fixture_line(pg_temp.umid('co'), 'um:ypay', 2600, 'income',
    pg_temp.umid('yew'), pg_temp.umid('water_back'), '2026-10-09', 'ILS', 'void'));

create function pg_temp.part(p_category text, p_amount bigint) returns jsonb language sql as $$
  select jsonb_build_object('category_id', pg_temp.umid(p_category), 'project_id', null,
    'amount_minor', p_amount, 'gross_up', false);
$$;
select tests.line_split(pg_temp.umid('irent'), jsonb_build_array(
  pg_temp.part('rent', 100000), pg_temp.part('general', 5000), pg_temp.part('water_back', 4000)));

create temp table um_rows as select * from private.utility_refund_rows(pg_temp.umid('co'), '2026-12-24');
create function pg_temp.got(p_label text) returns text language sql as $$
  select r.state || ':' || coalesce(r.source, '-') || ':' || coalesce((select label from pg_temp.um where id = r.payment_id), '-')
  from pg_temp.um_rows r where r.bill_id = pg_temp.umid(p_label);
$$;

select is(pg_temp.got('pw'), 'refunded:auto:pwpay', 'the singular החזר הוצאות משוכרים category refunds the bill');
select is(pg_temp.got('ew'), 'not_refunded:-:-', 'a near-miss general name does not');
select is(pg_temp.got('ow'), 'refunded:auto:owpay', 'extra spaces in the specific refund name still pair');
select is(pg_temp.got('aw'), 'refunded:auto:awpay', 'a leading number on the specific refund name is ignored');
select is(pg_temp.got('fw'), 'not_refunded:-:-', 'an expense category named like the refund does not');
select is(pg_temp.got('hw'), 'not_refunded:-:-', 'a pending payment in the refund category does not');
select is(pg_temp.got('yw'), 'not_refunded:-:-', 'a void payment in the refund category does not');

select tests.authenticate_as('um_owner');
select public.answer_utility_refund(pg_temp.umid('ia'), 'matched', pg_temp.umid('irent'), '2026-12-24');
reset role;

create temp table um_after as select * from private.utility_refund_rows(pg_temp.umid('co'), '2026-12-24');
select is(
  (select r.state || ':' || coalesce(r.source, '-') from um_after r where r.bill_id = pg_temp.umid('ia')),
  'refunded:owner', 'the owner-matched bill stays the owner''s');
select is(
  (select r.state || ':' || coalesce(r.source, '-') || ':' || coalesce((select label from pg_temp.um where id = r.payment_id), '-')
   from um_after r where r.bill_id = pg_temp.umid('ib')),
  'refunded:auto:irent', 'the sibling water-refund part still refunds the other bill');

select tests.authenticate_as('um_owner');
create temp table um_income as
  select l from jsonb_array_elements(public.list_utility_income(pg_temp.umid('ow'), 2, '2026-12-24')->'lines') l;
select is(
  (select l->>'refund_category' from um_income where (l->>'transaction_id')::uuid = pg_temp.umid('owpay')),
  'true', 'an unsplit line in the spaced refund category is marked as one');
reset role;
select is(private.utility_wrong_category(pg_temp.umid('co'), pg_temp.umid('pwpay'), pg_temp.umid('water')), false,
  'the singular general category raises no wrong-category note');
select is(private.utility_wrong_category(pg_temp.umid('co'), pg_temp.umid('ewpay'), pg_temp.umid('water')), true,
  'the near-miss general name still raises it');

select * from finish();
rollback;
