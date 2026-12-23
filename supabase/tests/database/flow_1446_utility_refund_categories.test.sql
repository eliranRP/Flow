-- FLOW-1446: a refund filed in the income category made for it. A bill in מים וביוב is refunded by a line, or a
-- part of a split line, in "החזר מים וביוב" (or the general החזרי הוצאות משוכרים), by the same exact rules. Two
-- parts of one category each refund their own bill. A split bill counts its utility parts on its own property.
-- Invented names, ids and @example.com emails only. Amounts are cents.

begin;

select plan(23);

select tests.create_supabase_user('uc_owner', 'uc-owner@example.com');

create temp table uc (label text primary key, id uuid);
grant all on uc to authenticated;
create function pg_temp.ucid(p_label text) returns uuid language sql as $$ select id from pg_temp.uc where label = p_label; $$;
grant execute on function pg_temp.ucid(text) to authenticated;

insert into uc (label, id) values ('co', tests.fixture_company('uc_owner', 'Example Refund Books'));
insert into uc (label, id) values
  ('bills', tests.fixture_category(pg_temp.ucid('co'), '12 חשבונות שוטפים')),
  ('water', tests.fixture_category(pg_temp.ucid('co'), 'מים וביוב')),
  ('power', tests.fixture_category(pg_temp.ucid('co'), 'חשמל')),
  ('deposit', tests.fixture_category(pg_temp.ucid('co'), 'פיקדונות')),
  ('rent', tests.fixture_category(pg_temp.ucid('co'), 'הכנסות שכירות', 'income')),
  ('general', tests.fixture_category(pg_temp.ucid('co'), 'החזרי הוצאות משוכרים', 'income')),
  ('water_back', tests.fixture_category(pg_temp.ucid('co'), 'החזר מים וביוב', 'income')),
  ('power_back', tests.fixture_category(pg_temp.ucid('co'), 'החזר חשמל', 'income')),
  ('house', tests.fixture_project(pg_temp.ucid('co'), 'Example Hazel House')),
  ('oak', tests.fixture_project(pg_temp.ucid('co'), 'Example Oak House')),
  ('elm', tests.fixture_project(pg_temp.ucid('co'), 'Example Elm House')),
  ('fir', tests.fixture_project(pg_temp.ucid('co'), 'Example Fir House')),
  ('yew', tests.fixture_project(pg_temp.ucid('co'), 'Example Yew House')),
  ('ash', tests.fixture_project(pg_temp.ucid('co'), 'Example Ash House'));
update public.categories set parent_id = pg_temp.ucid('bills') where id in (pg_temp.ucid('water'), pg_temp.ucid('power'));
update public.categories set parent_id = pg_temp.ucid('general')
where id in (pg_temp.ucid('water_back'), pg_temp.ucid('power_back'));
with made as (
  insert into public.suppliers (company_id, name) values (pg_temp.ucid('co'), 'Example Utility Co') returning id
)
insert into uc (label, id) select 'utilco', id from made;

-- label, direction, category, project, date, amount. As of 2026-12-24.
create temp table uc_lines (label text, direction text, category text, project text, doc_date date, amount bigint);
insert into uc_lines values
  -- Hazel: one rent payment carries two water refunds and a power one.
  ('w1', 'expense', 'water', 'house', '2026-11-20', 15000),
  ('w2', 'expense', 'water', 'house', '2026-12-04', 10500),
  ('e1', 'expense', 'power', 'house', '2026-12-03', 8700),
  ('x1', 'expense', 'water', 'house', '2026-11-10', 170000),    -- the rent part's amount: not a refund
  ('rent1', 'income', 'rent', 'house', '2026-12-08', 204200),
  -- Oak: standalone lines.
  ('ow', 'expense', 'water', 'oak', '2026-10-05', 16200),       -- its own refund category
  ('owpay', 'income', 'water_back', 'oak', '2026-10-09', 16200),
  ('og', 'expense', 'power', 'oak', '2026-10-06', 7100),        -- the general category
  ('ogpay', 'income', 'general', 'oak', '2026-10-12', 7100),
  ('ox', 'expense', 'power', 'oak', '2026-09-06', 6600),        -- paid only in another utility's category
  ('oxpay', 'income', 'water_back', 'oak', '2026-09-10', 6600),
  ('on', 'expense', 'water', 'oak', '2026-08-01', 4300),        -- nothing pays it
  -- Elm: the owner matched the first of two water parts by hand; the second still refunds its bill.
  ('ea', 'expense', 'water', 'elm', '2026-11-01', 15300),
  ('eb', 'expense', 'water', 'elm', '2026-11-05', 10600),
  ('erent', 'income', 'rent', 'elm', '2026-11-08', 125900),
  -- Fir: two bills of one amount, two parts of it in the own and the general category; the owner matched one.
  ('fa', 'expense', 'water', 'fir', '2026-10-01', 9900),
  ('fb', 'expense', 'water', 'fir', '2026-10-03', 9900),
  ('frent', 'income', 'rent', 'fir', '2026-10-08', 119800),
  -- Yew: a water and a power bill of one amount, each with its own part; the owner matched the power bill.
  ('yw', 'expense', 'water', 'yew', '2026-10-01', 5500),
  ('ye', 'expense', 'power', 'yew', '2026-10-02', 5500),
  ('yrent', 'income', 'rent', 'yew', '2026-10-08', 111000),
  -- Ash: a bill split into power and a deposit counts its power part only.
  ('as', 'expense', 'power', 'ash', '2026-10-01', 36500),
  ('aspay', 'income', 'power_back', 'ash', '2026-10-05', 6500),
  ('ad', 'expense', 'power', 'ash', '2026-10-02', 30000);       -- split wholly outside the utilities: no bill
insert into uc (label, id)
select l.label, tests.fixture_line(pg_temp.ucid('co'), 'uc:' || l.label, l.amount, l.direction,
  pg_temp.ucid(l.project), pg_temp.ucid(l.category), l.doc_date)
from uc_lines l;
update public.transactions t set supplier_id = pg_temp.ucid('utilco')
from uc_lines l where t.id = pg_temp.ucid(l.label) and l.direction = 'expense';

create function pg_temp.part(p_category text, p_amount bigint, p_memo text default null) returns jsonb language sql as $$
  select jsonb_build_object('category_id', pg_temp.ucid(p_category), 'project_id', null, 'amount_minor', p_amount,
    'gross_up', false, 'memo', p_memo);
$$;
select tests.line_split(pg_temp.ucid('rent1'), jsonb_build_array(pg_temp.part('rent', 170000),
  pg_temp.part('water_back', 15000, 'water october'), pg_temp.part('water_back', 10500), pg_temp.part('power_back', 8700)));
select tests.line_split(pg_temp.ucid('erent'), jsonb_build_array(pg_temp.part('rent', 100000),
  pg_temp.part('water_back', 15300), pg_temp.part('water_back', 10600)));
select tests.line_split(pg_temp.ucid('frent'), jsonb_build_array(pg_temp.part('rent', 100000),
  pg_temp.part('general', 9900), pg_temp.part('water_back', 9900)));
select tests.line_split(pg_temp.ucid('yrent'), jsonb_build_array(pg_temp.part('rent', 100000),
  pg_temp.part('water_back', 5500), pg_temp.part('power_back', 5500)));
select tests.line_split(pg_temp.ucid('as'), jsonb_build_array(pg_temp.part('power', 6500), pg_temp.part('deposit', 30000)));
select tests.line_split(pg_temp.ucid('ad'), jsonb_build_array(pg_temp.part('deposit', 20000), pg_temp.part('deposit', 10000, 'second')));

select tests.authenticate_as('uc_owner');
select public.answer_utility_refund(pg_temp.ucid('ea'), 'matched', pg_temp.ucid('erent'), '2026-12-24');
select public.answer_utility_refund(pg_temp.ucid('fa'), 'matched', pg_temp.ucid('frent'), '2026-12-24');
select public.answer_utility_refund(pg_temp.ucid('ye'), 'matched', pg_temp.ucid('yrent'), '2026-12-24');
reset role;

-- The private rows, read as the test's owner role (members reach them only through the public reads).
create temp table uc_rows as select * from private.utility_refund_rows(pg_temp.ucid('co'), '2026-12-24');
create function pg_temp.got(p_label text) returns text language sql as $$
  select r.state || ':' || coalesce(r.source, '-') || ':' || coalesce((select label from pg_temp.uc where id = r.payment_id), '-')
  from pg_temp.uc_rows r where r.bill_id = pg_temp.ucid(p_label);
$$;

select is(pg_temp.got('w1'), 'refunded:auto:rent1', 'a part in the bill''s refund category refunds it');
select is(pg_temp.got('w2'), 'refunded:auto:rent1', 'the second part of the same category refunds its own bill');
select is(pg_temp.got('e1'), 'refunded:auto:rent1', 'another utility''s part refunds its bill, before 30 days too');
select is(pg_temp.got('x1'), 'not_refunded:-:-', 'the rent part refunds nothing');
select is(pg_temp.got('ow'), 'refunded:auto:owpay', 'a line that is not split, in the refund category, refunds the bill');
select is(pg_temp.got('og'), 'refunded:auto:ogpay', 'the general refunds category refunds a bill');
select is(pg_temp.got('ox'), 'not_refunded:-:-', 'another utility''s refund category does not');
select is(pg_temp.got('on'), 'not_refunded:-:-', 'a bill nothing pays is not refunded');
select is(pg_temp.got('ea'), 'refunded:owner:erent', 'the bill the owner matched stays the owner''s');
select is(pg_temp.got('eb'), 'refunded:auto:erent', 'the sibling part is still whole and refunds the next bill');
select is(pg_temp.got('fb'), 'refunded:auto:frent', 'a matched bill takes one part, not a same-amount part in each category');
select is(pg_temp.got('yw'), 'refunded:auto:yrent', 'nor another utility''s part of the same amount');
select is(pg_temp.got('as'), 'refunded:auto:aspay', 'a split bill is refunded by its utility part''s amount');
select is((select amount from uc_rows where bill_id = pg_temp.ucid('as')), 6500::bigint, 'and counts only that part');
select is((select count(*) from uc_rows where bill_id = pg_temp.ucid('ad')), 0::bigint,
  'a line split wholly outside the utilities is not a bill');

-- One payment refunds one bill: a second bill of the same amount stays open.
insert into uc (label, id) select 'ow2', tests.fixture_line(pg_temp.ucid('co'), 'uc:ow2', 16200, 'expense',
  pg_temp.ucid('oak'), pg_temp.ucid('water'), '2026-10-07');
update public.transactions set supplier_id = pg_temp.ucid('utilco') where id = pg_temp.ucid('ow2');
select is(
  (select string_agg(state, ' ' order by doc_date) from private.utility_refund_rows(pg_temp.ucid('co'), '2026-12-24')
   where bill_id in (pg_temp.ucid('ow'), pg_temp.ucid('ow2'))),
  'refunded not_refunded', 'a refund pays one bill only');

select is(private.utility_wrong_category(pg_temp.ucid('co'), pg_temp.ucid('erent'), pg_temp.ucid('water')), false,
  'the fix has nothing to move for a refund in the bill''s refund category');
select is(private.utility_wrong_category(pg_temp.ucid('co'), pg_temp.ucid('oxpay'), pg_temp.ucid('power')), true,
  'and does for one in another utility''s');

select tests.authenticate_as('uc_owner');
create temp table uc_list as
  select b from jsonb_array_elements(public.list_utility_refunds(null, '2026-12-24', true)->'bills') b;
select is(
  (select string_agg(b->>'wrong_category', ' ') from uc_list
   where (b->>'bill_transaction_id')::uuid in (pg_temp.ucid('w1'), pg_temp.ucid('ow'), pg_temp.ucid('og'), pg_temp.ucid('ea'))),
  'false false false false', 'none of them raises the wrong-category note');
select is(
  (select b->'payment'->'parts'->1->>'memo' from uc_list where (b->>'bill_transaction_id')::uuid = pg_temp.ucid('w1')),
  'water october', 'the payment''s parts carry their memos');

create temp table uc_income as
  select l from jsonb_array_elements(public.list_utility_income(pg_temp.ucid('w1'), 2, '2026-12-24')->'lines') l;
select is(
  (select jsonb_agg(p->'refund_category') from uc_income, jsonb_array_elements(l->'parts') p),
  '[false, true, true, false]'::jsonb, 'the income around a water bill marks the water refund parts');
select is(
  (select l->'parts'->1->>'memo' from uc_income), 'water october', 'with their memos');
select is((select l->'refund_category' from uc_income), 'false'::jsonb, 'and the rent line is not one itself');

select * from finish();
rollback;
