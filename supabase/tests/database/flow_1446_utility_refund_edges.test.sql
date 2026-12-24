-- FLOW-1446 edges the acceptance file does not cover: the plural "החזרי" name, a numbered bill
-- category, the bill's own refund category before the general one, a refund on another property,
-- a group sum in the refund category, a split bill's utility part on another property, the
-- one-month window, and the one-tap fix of a split bill (only the utility part moves).
-- Invented names, ids and @example.com emails only. Amounts are cents.

begin;

select plan(13);

select tests.create_supabase_user('ue_owner', 'ue-owner@example.com');

create temp table ue (label text primary key, id uuid);
grant all on ue to authenticated;
create function pg_temp.ueid(p_label text) returns uuid language sql as $$ select id from pg_temp.ue where label = p_label; $$;
grant execute on function pg_temp.ueid(text) to authenticated;

insert into ue (label, id) values ('co', tests.fixture_company('ue_owner', 'Example Refund Edge Books'));
insert into ue (label, id) values
  ('bills', tests.fixture_category(pg_temp.ueid('co'), '12 חשבונות שוטפים')),
  ('water', tests.fixture_category(pg_temp.ueid('co'), 'מים וביוב')),
  ('power_num', tests.fixture_category(pg_temp.ueid('co'), '12 חשמל')),
  ('deposit', tests.fixture_category(pg_temp.ueid('co'), 'פיקדונות')),
  ('rent', tests.fixture_category(pg_temp.ueid('co'), 'הכנסות שכירות', 'income')),
  ('general', tests.fixture_category(pg_temp.ueid('co'), 'החזרי הוצאות משוכרים', 'income')),
  ('water_backs', tests.fixture_category(pg_temp.ueid('co'), 'החזרי מים וביוב', 'income')),
  ('power_back', tests.fixture_category(pg_temp.ueid('co'), 'החזר חשמל', 'income')),
  ('pine', tests.fixture_project(pg_temp.ueid('co'), 'Example Pine House')),
  ('elm', tests.fixture_project(pg_temp.ueid('co'), 'Example Elm House')),
  ('oak', tests.fixture_project(pg_temp.ueid('co'), 'Example Oak House')),
  ('ash', tests.fixture_project(pg_temp.ueid('co'), 'Example Ash House')),
  ('fir', tests.fixture_project(pg_temp.ueid('co'), 'Example Fir House')),
  ('yew', tests.fixture_project(pg_temp.ueid('co'), 'Example Yew House')),
  ('hazel', tests.fixture_project(pg_temp.ueid('co'), 'Example Hazel House')),
  ('ivy', tests.fixture_project(pg_temp.ueid('co'), 'Example Ivy House'));
update public.categories set parent_id = pg_temp.ueid('bills')
where id in (pg_temp.ueid('water'), pg_temp.ueid('power_num'));
update public.categories set parent_id = pg_temp.ueid('general')
where id in (pg_temp.ueid('water_backs'), pg_temp.ueid('power_back'));
with made as (
  insert into public.suppliers (company_id, name) values (pg_temp.ueid('co'), 'Example Utility Co') returning id
)
insert into ue (label, id) select 'utilco', id from made;

-- label, direction, category, project, date, amount. As of 2026-12-24.
create temp table ue_lines (label text, direction text, category text, project text, doc_date date, amount bigint);
insert into ue_lines values
  -- Pine: the plural refund category.
  ('pw', 'expense', 'water', 'pine', '2026-10-05', 16200),
  ('pwpay', 'income', 'water_backs', 'pine', '2026-10-09', 16200),
  -- Elm: a numbered bill category still pairs with "החזר" and the name without the number.
  ('ep', 'expense', 'power_num', 'elm', '2026-10-06', 7100),
  ('eppay', 'income', 'power_back', 'elm', '2026-10-12', 7100),
  -- Oak: the specific refund is farther in date; the general one is closer. The specific one wins.
  ('ow', 'expense', 'water', 'oak', '2026-10-01', 8000),
  ('owgen', 'income', 'general', 'oak', '2026-10-03', 8000),
  ('owspec', 'income', 'water_backs', 'oak', '2026-10-10', 8000),
  -- Ash: a refund-category payment on another property does not refund the bill.
  ('aw', 'expense', 'water', 'ash', '2026-10-05', 5400),
  ('awpay', 'income', 'water_backs', 'oak', '2026-10-09', 5400),
  -- Fir: two bills of one category, one payment of their sum in the refund category.
  ('fa', 'expense', 'water', 'fir', '2026-09-04', 4000),
  ('fb', 'expense', 'water', 'fir', '2026-09-22', 5000),
  ('fpay', 'income', 'water_backs', 'fir', '2026-10-07', 9000),
  -- Yew: a split bill whose other utility part sits on another property counts only its own.
  ('ys', 'expense', 'power_num', 'yew', '2026-10-01', 10000),
  ('yspay', 'income', 'power_back', 'yew', '2026-10-05', 7000),
  ('yswhole', 'income', 'power_back', 'yew', '2026-10-06', 10000),
  -- Hazel: a refund-category payment more than a month before the bill does not match.
  ('hw', 'expense', 'water', 'hazel', '2026-11-20', 4300),
  ('hpay', 'income', 'water_backs', 'hazel', '2026-10-10', 4300),
  -- Ivy: a split bill the owner matched to rent plus the utility part; the fix splits that part only.
  ('is', 'expense', 'power_num', 'ivy', '2026-10-01', 36500),
  ('irent', 'income', 'rent', 'ivy', '2026-10-08', 106500),
  -- Pine again: the owner matched a payment already in the refund category; the fix has nothing to move.
  ('pk', 'expense', 'water', 'pine', '2026-11-05', 3300),
  ('pkpay', 'income', 'water_backs', 'pine', '2026-11-09', 3300);
insert into ue (label, id)
select l.label, tests.fixture_line(pg_temp.ueid('co'), 'ue:' || l.label, l.amount, l.direction,
  pg_temp.ueid(l.project), pg_temp.ueid(l.category), l.doc_date)
from ue_lines l;
update public.transactions t set supplier_id = pg_temp.ueid('utilco')
from ue_lines l where t.id = pg_temp.ueid(l.label) and l.direction = 'expense';

create function pg_temp.part(p_category text, p_amount bigint, p_project text default null) returns jsonb language sql as $$
  select jsonb_build_object(
    'category_id', pg_temp.ueid(p_category),
    'project_id', case when p_project is null then null else pg_temp.ueid(p_project) end,
    'amount_minor', p_amount, 'gross_up', false);
$$;
select tests.line_split(pg_temp.ueid('ys'), jsonb_build_array(
  pg_temp.part('power_num', 7000, 'yew'), pg_temp.part('power_num', 3000, 'oak')));
select tests.line_split(pg_temp.ueid('is'), jsonb_build_array(
  pg_temp.part('power_num', 6500), pg_temp.part('deposit', 30000)));

create temp table ue_rows as select * from private.utility_refund_rows(pg_temp.ueid('co'), '2026-12-24');
create function pg_temp.got(p_label text) returns text language sql as $$
  select r.state || ':' || coalesce(r.source, '-') || ':' || coalesce((select label from pg_temp.ue where id = r.payment_id), '-')
  from pg_temp.ue_rows r where r.bill_id = pg_temp.ueid(p_label);
$$;

select is(pg_temp.got('pw'), 'refunded:auto:pwpay', 'the plural החזרי category refunds the bill');
select is(pg_temp.got('ep'), 'refunded:auto:eppay', 'a numbered bill category still pairs with החזר and the bare name');
select is(pg_temp.got('ow'), 'refunded:auto:owspec', 'the bill''s own refund category wins over a closer general payment');
select is(pg_temp.got('aw'), 'not_refunded:-:-', 'a refund-category payment on another property does not');
select is(pg_temp.got('fa'), 'refunded:auto:fpay', 'two bills of one category are refunded by their sum in the refund category');
select is(pg_temp.got('fb'), 'refunded:auto:fpay', 'and the second bill of that group too');
select is((select amount from ue_rows where bill_id = pg_temp.ueid('ys')), 7000::bigint,
  'a split bill counts only its utility part on its own property');
select is(pg_temp.got('ys'), 'refunded:auto:yspay', 'and is refunded by that part''s amount');
select is(
  (select count(*) from ue_rows where payment_id = pg_temp.ueid('yswhole')),
  0::bigint, 'a payment of the whole split line does not refund the utility part');
select is(pg_temp.got('hw'), 'not_refunded:-:-', 'a refund-category payment more than a month before the bill does not');

select tests.authenticate_as('ue_owner');
select public.answer_utility_refund(pg_temp.ueid('is'), 'matched', pg_temp.ueid('irent'), '2026-12-24');
select is(public.refile_utility_refund(pg_temp.ueid('is'), pg_temp.ueid('irent'))->>'part_minor', '6500',
  'refile of a split bill splits off the utility part, not the whole line');
reset role;
select is(private.line_split_parts(pg_temp.ueid('irent')),
  jsonb_build_array(
    jsonb_build_object('category_id', pg_temp.ueid('power_num'), 'project_id', pg_temp.ueid('ivy'),
      'amount_minor', 6500, 'gross_up', false),
    jsonb_build_object('category_id', pg_temp.ueid('rent'), 'project_id', null,
      'amount_minor', 100000, 'gross_up', false)),
  'the rest of that payment stays rent');

select tests.authenticate_as('ue_owner');
select public.answer_utility_refund(pg_temp.ueid('pk'), 'matched', pg_temp.ueid('pkpay'), '2026-12-24');
select throws_ok(
  format('select public.refile_utility_refund(%L, %L)', pg_temp.ueid('pk'), pg_temp.ueid('pkpay')),
  'P0001', 'refund already in the bill''s category',
  'refile is refused when the payment is already in the refund category');

select * from finish();
rollback;
