-- FLOW-1446 guards the acceptance file and the earlier edge files do not cover: a refund-category
-- payment in another currency, a split refund part filed to another property, a payment after as_of,
-- a removed payment, one agora off, the one-month window's near edge, a rejected pair, a split
-- payment's wrong-category note, a split bill filed under the parent utilities category, a line of
-- one unit, and list_utility_income marking the general refund category.
-- Invented names, ids and @example.com emails only. Amounts are cents.

begin;

select plan(17);

select tests.create_supabase_user('ug_owner', 'ug-owner@example.com');

create temp table ug (label text primary key, id uuid);
grant all on ug to authenticated;
create function pg_temp.ugid(p_label text) returns uuid language sql as $$ select id from pg_temp.ug where label = p_label; $$;
grant execute on function pg_temp.ugid(text) to authenticated;

insert into ug (label, id) values ('co', tests.fixture_company('ug_owner', 'Example Refund Guard Books'));
insert into ug (label, id) values
  ('bills', tests.fixture_category(pg_temp.ugid('co'), '12 חשבונות שוטפים')),
  ('water', tests.fixture_category(pg_temp.ugid('co'), 'מים וביוב')),
  ('power', tests.fixture_category(pg_temp.ugid('co'), 'חשמל')),
  ('rent', tests.fixture_category(pg_temp.ugid('co'), 'הכנסות שכירות', 'income')),
  ('general', tests.fixture_category(pg_temp.ugid('co'), 'החזרי הוצאות משוכרים', 'income')),
  ('water_back', tests.fixture_category(pg_temp.ugid('co'), 'החזר מים וביוב', 'income')),
  ('power_back', tests.fixture_category(pg_temp.ugid('co'), 'החזר חשמל', 'income')),
  ('pine', tests.fixture_project(pg_temp.ugid('co'), 'Example Pine House')),
  ('oak', tests.fixture_project(pg_temp.ugid('co'), 'Example Oak House')),
  ('elm', tests.fixture_project(pg_temp.ugid('co'), 'Example Elm House')),
  ('ash', tests.fixture_project(pg_temp.ugid('co'), 'Example Ash House')),
  ('fir', tests.fixture_project(pg_temp.ugid('co'), 'Example Fir House')),
  ('yew', tests.fixture_project(pg_temp.ugid('co'), 'Example Yew House')),
  ('hazel', tests.fixture_project(pg_temp.ugid('co'), 'Example Hazel House')),
  ('ivy', tests.fixture_project(pg_temp.ugid('co'), 'Example Ivy House')),
  ('cedar', tests.fixture_project(pg_temp.ugid('co'), 'Example Cedar House')),
  ('birch', tests.fixture_project(pg_temp.ugid('co'), 'Example Birch House')),
  ('maple', tests.fixture_project(pg_temp.ugid('co'), 'Example Maple House'));
update public.categories set parent_id = pg_temp.ugid('bills')
where id in (pg_temp.ugid('water'), pg_temp.ugid('power'));
update public.categories set parent_id = pg_temp.ugid('general')
where id in (pg_temp.ugid('water_back'), pg_temp.ugid('power_back'));
with made as (
  insert into public.suppliers (company_id, name) values (pg_temp.ugid('co'), 'Example Utility Co') returning id
)
insert into ug (label, id) select 'utilco', id from made;

-- Posted ILS lines unless noted. As of 2026-12-24.
create temp table ug_lines (label text, direction text, category text, project text, doc_date date, amount bigint);
insert into ug_lines values
  -- Pine: a USD payment of the same minor amount in the refund category.
  ('pw', 'expense', 'water', 'pine', '2026-10-05', 5400),
  -- Oak: a split rent line whose water-refund part is filed to Elm.
  ('ow', 'expense', 'water', 'oak', '2026-10-05', 6200),
  ('orent', 'income', 'rent', 'oak', '2026-10-09', 106200),
  -- Ash: the payment is after the as-of date used below.
  ('aw', 'expense', 'water', 'ash', '2026-10-05', 4300),
  ('apay', 'income', 'water_back', 'ash', '2026-10-20', 4300),
  -- Fir: the payment is later removed.
  ('fw', 'expense', 'water', 'fir', '2026-10-05', 3900),
  ('fpay', 'income', 'water_back', 'fir', '2026-10-09', 3900),
  -- Yew: one agora off.
  ('yw', 'expense', 'water', 'yew', '2026-10-05', 2800),
  ('ypay', 'income', 'water_back', 'yew', '2026-10-09', 2801),
  -- Hazel: a payment exactly one month before the bill.
  ('hw', 'expense', 'water', 'hazel', '2026-11-20', 3100),
  ('hpay', 'income', 'water_back', 'hazel', '2026-10-20', 3100),
  -- Ivy: Flow matches the refund-category payment; the owner then rejects the pair.
  ('iw', 'expense', 'water', 'ivy', '2026-10-05', 4700),
  ('ipay', 'income', 'water_back', 'ivy', '2026-10-09', 4700),
  -- Cedar: a split rent line whose water-refund part refunds the bill.
  ('cw', 'expense', 'water', 'cedar', '2026-10-05', 5100),
  ('crent', 'income', 'rent', 'cedar', '2026-10-09', 105100),
  -- Birch: a bill filed under the parent utilities category, split into power 7000 and water 4000.
  ('bw', 'expense', 'bills', 'birch', '2026-10-01', 11000),
  ('bwater', 'income', 'water_back', 'birch', '2026-10-05', 11000),
  -- Maple: the same split, refunded in the larger part's refund category.
  ('mw', 'expense', 'bills', 'maple', '2026-10-01', 11000),
  ('mpower', 'income', 'power_back', 'maple', '2026-10-05', 11000),
  -- Elm: a line of one unit is not a bill; the general category refunds a real bill.
  ('tiny', 'expense', 'water', 'elm', '2026-10-05', 100),
  ('ew', 'expense', 'water', 'elm', '2026-10-06', 3600),
  ('egen', 'income', 'general', 'elm', '2026-10-10', 3600);
insert into ug (label, id)
select l.label, tests.fixture_line(pg_temp.ugid('co'), 'ug:' || l.label, l.amount, l.direction,
  pg_temp.ugid(l.project), pg_temp.ugid(l.category), l.doc_date)
from ug_lines l;
update public.transactions t set supplier_id = pg_temp.ugid('utilco')
from ug_lines l where t.id = pg_temp.ugid(l.label) and l.direction = 'expense';

insert into ug (label, id) values
  ('pwpay', tests.fixture_line(pg_temp.ugid('co'), 'ug:pwpay', 5400, 'income',
    pg_temp.ugid('pine'), pg_temp.ugid('water_back'), '2026-10-09', 'USD'));

create function pg_temp.part(p_category text, p_amount bigint, p_project text default null) returns jsonb language sql as $$
  select jsonb_build_object(
    'category_id', pg_temp.ugid(p_category),
    'project_id', case when p_project is null then null else pg_temp.ugid(p_project) end,
    'amount_minor', p_amount, 'gross_up', false);
$$;
select tests.line_split(pg_temp.ugid('orent'), jsonb_build_array(
  pg_temp.part('rent', 100000), pg_temp.part('water_back', 6200, 'elm')));
select tests.line_split(pg_temp.ugid('crent'), jsonb_build_array(
  pg_temp.part('rent', 100000), pg_temp.part('water_back', 5100)));
select tests.line_split(pg_temp.ugid('bw'), jsonb_build_array(
  pg_temp.part('power', 7000), pg_temp.part('water', 4000)));
select tests.line_split(pg_temp.ugid('mw'), jsonb_build_array(
  pg_temp.part('power', 7000), pg_temp.part('water', 4000)));

update public.transactions set removed_at = now() where id = pg_temp.ugid('fpay');

create temp table ug_rows as select * from private.utility_refund_rows(pg_temp.ugid('co'), '2026-12-24');
create function pg_temp.got(p_label text) returns text language sql as $$
  select r.state || ':' || coalesce(r.source, '-') || ':' || coalesce((select label from pg_temp.ug where id = r.payment_id), '-')
  from pg_temp.ug_rows r where r.bill_id = pg_temp.ugid(p_label);
$$;

select is(pg_temp.got('pw'), 'not_refunded:-:-', 'a USD payment in the refund category does not refund an ILS bill');
select is(pg_temp.got('ow'), 'not_refunded:-:-', 'a split refund part filed to another property does not');
select is(
  (select state from private.utility_refund_rows(pg_temp.ugid('co'), '2026-10-15') where bill_id = pg_temp.ugid('aw')),
  'waiting', 'a refund-category payment after as_of does not count yet');
select is(pg_temp.got('aw'), 'refunded:auto:apay', 'and counts once as_of reaches it');
select is(pg_temp.got('fw'), 'not_refunded:-:-', 'a removed payment in the refund category does not');
select is(pg_temp.got('yw'), 'not_refunded:-:-', 'one agora off in the refund category does not');
select is(pg_temp.got('hw'), 'refunded:auto:hpay', 'a refund-category payment exactly one month before the bill does');
select is(pg_temp.got('iw'), 'refunded:auto:ipay', 'the refund-category payment matches before the owner rejects it');

select tests.authenticate_as('ug_owner');
select is(public.answer_utility_refund(pg_temp.ugid('iw'), 'rejected', pg_temp.ugid('ipay'), '2026-12-24')->>'state',
  'rejected', 'the owner rejects that pair');
reset role;
select is(
  (select state || ':' || coalesce(source, '-') from private.utility_refund_rows(pg_temp.ugid('co'), '2026-12-24')
   where bill_id = pg_temp.ugid('iw')),
  'not_refunded:-', 'a rejected refund-category pair is not matched again');

select is(pg_temp.got('cw'), 'refunded:auto:crent', 'a split refund-category part refunds the bill');
select tests.authenticate_as('ug_owner');
select is(
  (select (b->>'wrong_category') from jsonb_array_elements(public.list_utility_refunds(null, '2026-12-24', true)->'bills') b
   where (b->>'bill_transaction_id')::uuid = pg_temp.ugid('cw')),
  'false', 'and raises no wrong-category note');
reset role;

select is((select amount || ':' || (select label from pg_temp.ug where id = category_id)
           from ug_rows where bill_id = pg_temp.ugid('bw')),
  '11000:power', 'a split bill under the parent category counts its utility parts and takes the largest part');
select is(pg_temp.got('bw'), 'not_refunded:-:-', 'so the smaller part''s refund category does not refund the sum');
select is(pg_temp.got('mw'), 'refunded:auto:mpower', 'and the larger part''s refund category does');
select is((select count(*) from ug_rows where bill_id = pg_temp.ugid('tiny')), 0::bigint,
  'a line of one unit is not a bill');

select tests.authenticate_as('ug_owner');
select is(
  (select l->>'refund_category' from jsonb_array_elements(public.list_utility_income(pg_temp.ugid('ew'), 2, '2026-12-24')->'lines') l
   where (l->>'transaction_id')::uuid = pg_temp.ugid('egen')),
  'true', 'list_utility_income marks an unsplit general refund-category line as one');

select * from finish();
rollback;
