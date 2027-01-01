-- FLOW-1451 (20261213232036_flow_1451_small_reads.sql), speed only: private.utility_refund_categories,
-- private.loan_schedule_escrow_for_date and public.refile_utility_refund answer as they did before it. The old query
-- bodies of the first two are copied here and compared over fixtures; the refile's answers are pinned to what the
-- old body gave. Invented names, ids and @example.com emails only. Amounts are cents.

begin;

select plan(14);

select tests.create_supabase_user('f1451_owner', 'f1451-owner@example.com');

create temp table f (label text primary key, id uuid);
grant all on f to authenticated;
create function pg_temp.id(p_label text) returns uuid language sql as $$ select id from pg_temp.f where label = p_label; $$;
grant execute on function pg_temp.id(text) to authenticated;

-- 1. Refund categories: both name forms, two expense categories of one normalised name, two income matches of one
-- form, no match, the general one, and an expense category that is itself named like the general one.
insert into f (label, id) values ('co', tests.fixture_company('f1451_owner', 'Example Small Reads Co'));
insert into f (label, id) values
  ('water', tests.fixture_category(pg_temp.id('co'), 'מים')),
  ('water7', tests.fixture_category(pg_temp.id('co'), '7 מים')),
  ('gas', tests.fixture_category(pg_temp.id('co'), 'גז')),
  ('deposit', tests.fixture_category(pg_temp.id('co'), 'פיקדונות')),
  ('owed', tests.fixture_category(pg_temp.id('co'), 'הוצאות משוכר')),
  ('power', tests.fixture_category(pg_temp.id('co'), 'חשמל')),
  ('bills', tests.fixture_category(pg_temp.id('co'), '12 חשבונות שוטפים')),
  ('water_back', tests.fixture_category(pg_temp.id('co'), 'החזר מים', 'income')),
  ('water_back2', tests.fixture_category(pg_temp.id('co'), '3  החזר   מים', 'income')),
  ('water_backs', tests.fixture_category(pg_temp.id('co'), 'החזרי מים', 'income')),
  ('gas_backs', tests.fixture_category(pg_temp.id('co'), 'החזרי גז', 'income')),
  ('owed_back', tests.fixture_category(pg_temp.id('co'), 'החזר הוצאות משוכר', 'income')),
  ('general', tests.fixture_category(pg_temp.id('co'), 'החזרי הוצאות משוכרים', 'income')),
  ('blank', tests.fixture_category(pg_temp.id('co'), '   '));

create function pg_temp.old_refund_categories(p_company uuid)
returns table (bill_category_id uuid, category_id uuid, general boolean)
language sql stable set search_path = '' as $$
  with c as (
    select x.id, x.kind,
      btrim(regexp_replace(regexp_replace(x.name, '^\s*\d+\s+', ''), '\s+', ' ', 'g')) as name
    from public.categories x
    where x.company_id = p_company
  )
  select c.id, c.id, false from c
  union all
  select e.id, i.id, false
  from c e
  join c i on i.kind = 'income' and i.name in ('החזר ' || e.name, 'החזרי ' || e.name)
  where e.kind = 'expense' and e.name <> ''
  union all
  select e.id, i.id, true
  from c e
  join c i on i.kind = 'income' and i.name ~ '^החזרי? הוצאות (מ|ה|מה)?שוכר(ת|ים)?$'
  where e.kind = 'expense';
$$;

select bag_eq(
  $$ select * from private.utility_refund_categories(pg_temp.id('co')) $$,
  $$ select * from pg_temp.old_refund_categories(pg_temp.id('co')) $$,
  'the refund categories are the same rows, each as many times'
);
select results_eq(
  $$ select count(*) from private.utility_refund_categories(pg_temp.id('co')) k
     where k.bill_category_id in (pg_temp.id('water'), pg_temp.id('water7')) and k.category_id <> k.bill_category_id
       and not k.general $$,
  $$ values (6::bigint) $$,
  'the fixture has both name forms and several matches'
);
select is(
  (select count(*) from private.utility_refund_categories(pg_temp.id('co')) k
   where k.bill_category_id = pg_temp.id('power') and k.category_id <> k.bill_category_id and not k.general),
  0::bigint, 'and a category no name matches');

-- 2. The escrow due for a date. Rows on month starts and ends, two in one month, a month with none.
with made as (
  insert into public.loans (company_id, name, principal_minor, annual_rate_ppm, term_months, start_date, payment_minor,
    escrow_minor, currency)
  values (pg_temp.id('co'), 'Example Bank mortgage', 20000000, 60000, 360, '2026-01-01', 169910, 50000, 'USD')
  returning id
)
insert into f (label, id) select 'loan', id from made;
delete from public.loan_schedule_rows where loan_id = pg_temp.id('loan');
insert into public.loan_schedule_rows (company_id, loan_id, period, due_date, interest_minor, escrow_minor,
  principal_minor, payment_minor, balance_minor)
select pg_temp.id('co'), pg_temp.id('loan'), r.period, r.due_date, 0, r.period * 100, 0, 0, 0
from (values (1, date '2025-12-31'), (2, date '2026-01-01'), (3, date '2026-01-31'), (4, date '2026-02-28'),
  (5, date '2026-04-15'), (6, date '2026-04-01'), (7, date '2026-06-30'), (8, date '2028-02-29'),
  (9, date '2026-04-15')) r(period, due_date);

create function pg_temp.old_escrow(p_company uuid, p_loan uuid, p_date date)
returns bigint language sql stable set search_path = '' as $$
  select coalesce(
    (select s.escrow_minor from public.loan_schedule_rows s
     where s.company_id = p_company and s.loan_id = p_loan and s.due_date = p_date
     order by s.period limit 1),
    (select s.escrow_minor from public.loan_schedule_rows s
     where s.company_id = p_company and s.loan_id = p_loan
       and date_trunc('month', s.due_date) = date_trunc('month', p_date)
     order by s.period limit 1),
    (select s.escrow_minor from public.loan_schedule_rows s
     where s.company_id = p_company and s.loan_id = p_loan and s.due_date <= p_date
     order by s.period desc limit 1)
  );
$$;

create function pg_temp.escrow_diffs() returns bigint language sql as $$
  select count(*) from (
    select d::date as day from generate_series(timestamp '2025-11-01', timestamp '2028-04-30', interval '1 day') d
    union all select null
  ) days
  where private.loan_schedule_escrow_for_date(pg_temp.id('co'), pg_temp.id('loan'), days.day)
    is distinct from pg_temp.old_escrow(pg_temp.id('co'), pg_temp.id('loan'), days.day);
$$;

set local timezone = 'UTC';
select is(pg_temp.escrow_diffs(), 0::bigint, 'every date, inside and outside the schedule, gives the same escrow');
set local timezone = 'Pacific/Kiritimati';
select is(pg_temp.escrow_diffs(), 0::bigint, 'and in a zone far ahead of UTC');
set local timezone = 'America/Santiago';
select is(pg_temp.escrow_diffs(), 0::bigint, 'and in one that changes its clock at midnight');
set local timezone = 'UTC';
select is(
  (select string_agg(coalesce(private.loan_schedule_escrow_for_date(pg_temp.id('co'), pg_temp.id('loan'), d)::text, '-'),
     ' ' order by d)
   from unnest(array[date '2025-11-30', '2026-01-15', '2026-02-01', '2026-03-31', '2026-04-30']) d),
  '- 200 400 400 500', 'before the first row none; else the month''s first by period, else the latest before');

-- 3. The refile. A bill whose line is filed outside the utilities but has a utility part counts that part's category.
update public.categories set parent_id = pg_temp.id('bills') where id = pg_temp.id('power');
insert into f (label, id) values ('house', tests.fixture_project(pg_temp.id('co'), 'Example Hazel House'));
with made as (
  insert into public.suppliers (company_id, name) values (pg_temp.id('co'), 'Example Utility Co') returning id
)
insert into f (label, id) select 'utilco', id from made;
insert into f (label, id)
select l.label, tests.fixture_line(pg_temp.id('co'), 'f1451:' || l.label, l.amount, l.direction, pg_temp.id('house'),
  pg_temp.id(l.category), l.doc_date)
from (values ('bill', 'expense', 'deposit', date '2026-10-01', 36500::bigint),
  ('unmatched', 'expense', 'power', date '2026-10-02', 7100),
  ('pay', 'income', 'water_back', date '2026-10-05', 6500)) l(label, direction, category, doc_date, amount);
update public.transactions set supplier_id = pg_temp.id('utilco')
where id in (pg_temp.id('bill'), pg_temp.id('unmatched'));
select tests.line_split(pg_temp.id('bill'), jsonb_build_array(
  jsonb_build_object('category_id', pg_temp.id('power'), 'project_id', null, 'amount_minor', 6500, 'gross_up', false),
  jsonb_build_object('category_id', pg_temp.id('deposit'), 'project_id', null, 'amount_minor', 30000,
    'gross_up', false)));

select tests.authenticate_as('f1451_owner');
select public.answer_utility_refund(pg_temp.id('bill'), 'matched', pg_temp.id('pay'), '2026-12-24');

select throws_ok(
  format('select public.refile_utility_refund(%L, %L)', pg_temp.id('unmatched'), pg_temp.id('pay')),
  'P0001', 'refund not matched', 'an unmatched bill is refused');

create temp table refiled as
  select public.refile_utility_refund(pg_temp.id('bill'), pg_temp.id('pay')) as r;
select is((select r->>'mode' from refiled), 'move', 'the matched bill''s payment is moved');
select is((select (r->>'category_id')::uuid from refiled), pg_temp.id('power'),
  'to the category of the bill''s utility part, not the line''s');
select is((select r->'part_minor' from refiled), 'null'::jsonb, 'with no part');
select is(
  (select (r->'refile'->>'from_category_id')::uuid from refiled), pg_temp.id('water_back'),
  'and it says where it was');
reset role;
select is((select category_id from public.transactions where id = pg_temp.id('pay')), pg_temp.id('power'),
  'the payment is filed there');
select tests.authenticate_as('f1451_owner');
select throws_ok(
  format('select public.refile_utility_refund(%L, %L)', pg_temp.id('bill'), pg_temp.id('pay')),
  'P0001', 'refund already in the bill''s category', 'a second refile is refused');

select * from finish();
rollback;
