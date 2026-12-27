-- FLOW-1442. recurring_changes_both returns Home's two recurring-change lists in one answer; each half is the answer of
-- the read it replaces on Home's boot (recurring_changes, recurring_amount_changes), element for element and in the
-- same order. Invented data only. Amounts are agorot. "Today" is 2026-12-09.

begin;

select plan(13);

do $users$
begin
  perform tests.create_supabase_user('rb_owner', 'rb-owner@example.com');
  perform tests.create_supabase_user('rb_outsider', 'rb-outsider@example.com');
  perform tests.create_supabase_user('rb_nobody', 'rb-nobody@example.com');
end
$users$;

create temp table rb (label text primary key, id uuid);
grant all on rb to authenticated, service_role;

create or replace function pg_temp.id(p_label text)
returns uuid
language sql
as $$ select id from pg_temp.rb where label = p_label; $$;
grant execute on function pg_temp.id(text) to authenticated, service_role;

insert into rb (label, id) values
  ('co', tests.fixture_company('rb_owner', 'Example Both Reads LLC')),
  ('other_co', tests.fixture_company('rb_outsider', 'Example Outside LLC'));
insert into rb (label, id) values
  ('elm', tests.fixture_project(pg_temp.id('co'), 'Elm House')),
  ('utilities', tests.fixture_category(pg_temp.id('co'), 'Utilities'));

insert into public.suppliers (company_id, name)
select pg_temp.id('co'), n
from unnest(array['Northgate Servicing', 'Rent Landlord', 'Gas Company', 'Water Board', 'Cleaning Crew',
  'Dismissed Vendor']) n;
insert into rb (label, id)
select lower(split_part(s.name, ' ', 1)), s.id
from public.suppliers s where s.company_id = pg_temp.id('co');

insert into public.loans (company_id, name, principal_minor, annual_rate_ppm, term_months, start_date, payment_minor,
  escrow_minor, currency, project_id)
values (pg_temp.id('co'), 'Elm mortgage', 10000000, 60000, 360, '2026-08-01', 200000, 60000, 'ILS', pg_temp.id('elm'));
insert into rb select 'loan', id from public.loans where name = 'Elm mortgage';

-- label, party, date, amount (positive), loan parts (interest, escrow, principal; null: no loan split)
create temp table rb_lines (label text, party text, doc_date date, amount bigint, interest bigint, escrow bigint,
  principal bigint);
insert into rb_lines values
  -- northgate: a loan payment whose escrow rose 24000 (12%): an amount change, not a 20% one.
  ('ng_09', 'northgate', '2026-09-06', 200000, 80000, 60000, 60000),
  ('ng_10', 'northgate', '2026-10-06', 200000, 80000, 60000, 60000),
  ('ng_11', 'northgate', '2026-11-06', 200000, 80000, 60000, 60000),
  ('ng_12', 'northgate', '2026-12-06', 224000, 80000, 84000, 60000),
  -- rent: 30% up, in both lists.
  ('rent_09', 'rent', '2026-09-01', 100000, null, null, null),
  ('rent_10', 'rent', '2026-10-01', 100000, null, null, null),
  ('rent_11', 'rent', '2026-11-01', 100000, null, null, null),
  ('rent_12', 'rent', '2026-12-01', 130000, null, null, null),
  -- gas: 8% up, an amount change only.
  ('gas_09', 'gas', '2026-09-03', 50000, null, null, null),
  ('gas_10', 'gas', '2026-10-03', 50000, null, null, null),
  ('gas_11', 'gas', '2026-11-03', 50000, null, null, null),
  ('gas_12', 'gas', '2026-12-03', 54000, null, null, null),
  -- water: 3% up and under the 5-unit floor: in neither list.
  ('water_09', 'water', '2026-09-04', 10000, null, null, null),
  ('water_10', 'water', '2026-10-04', 10000, null, null, null),
  ('water_11', 'water', '2026-11-04', 10000, null, null, null),
  ('water_12', 'water', '2026-12-04', 10300, null, null, null),
  -- cleaning: 50% down, in both lists.
  ('clean_09', 'cleaning', '2026-09-05', 40000, null, null, null),
  ('clean_10', 'cleaning', '2026-10-05', 40000, null, null, null),
  ('clean_11', 'cleaning', '2026-11-05', 40000, null, null, null),
  ('clean_12', 'cleaning', '2026-12-05', 20000, null, null, null),
  -- dismissed: 30% up, dismissed by the owner below.
  ('dis_09', 'dismissed', '2026-09-07', 20000, null, null, null),
  ('dis_10', 'dismissed', '2026-10-07', 20000, null, null, null),
  ('dis_11', 'dismissed', '2026-11-07', 20000, null, null, null),
  ('dis_12', 'dismissed', '2026-12-07', 26000, null, null, null);

insert into rb (label, id)
select l.label, tests.fixture_line(pg_temp.id('co'), 'rb:' || l.label, l.amount, 'expense', pg_temp.id('elm'),
  pg_temp.id('utilities'), l.doc_date)
from rb_lines l;
update public.transactions t
set supplier_id = pg_temp.id(l.party)
from rb_lines l
where t.id = pg_temp.id(l.label);

select tests.loan_split(pg_temp.id(l.label), pg_temp.id('loan'), jsonb_build_array(
  jsonb_build_object('part', 'interest', 'amount_minor', l.interest, 'scheduled_minor', 80000,
    'category_id', (select c.id from public.categories c where c.company_id = pg_temp.id('co') and c.kind = 'expense'
      and c.name = 'ריבית משכנתא')),
  jsonb_build_object('part', 'escrow', 'amount_minor', l.escrow, 'scheduled_minor', 60000,
    'category_id', (select c.id from public.categories c where c.company_id = pg_temp.id('co') and c.kind = 'expense'
      and c.name = 'מסים וביטוח')),
  jsonb_build_object('part', 'principal', 'amount_minor', l.principal, 'scheduled_minor', 60000,
    'category_id', (select c.id from public.categories c where c.company_id = pg_temp.id('co') and c.kind = 'expense'
      and c.name = 'תשלומי הלוואה'))))
from rb_lines l
where l.interest is not null;

-- Each read's answer and the one read's answer, as the owner, kept in a table to compare.
create temp table rb_answers (step text primary key, changes jsonb, amount jsonb, whole jsonb);
grant all on rb_answers to authenticated, anon;

select tests.authenticate_as('rb_owner');
insert into rb_answers values (
  'plain',
  public.recurring_changes('2026-12-09'),
  public.recurring_amount_changes('2026-12-09'),
  public.recurring_changes_both('2026-12-09')
);
select tests.clear_authentication();
reset role;

select is(
  (select whole->'changes' from rb_answers where step = 'plain'),
  (select changes from rb_answers where step = 'plain'),
  'the changes half is recurring_changes'' answer'
);
select is(
  (select whole->'amount_changes' from rb_answers where step = 'plain'),
  (select amount from rb_answers where step = 'plain'),
  'the amount_changes half is recurring_amount_changes'' answer'
);
select is(
  (select array_agg(k order by k) from rb_answers, jsonb_object_keys(whole) k where step = 'plain'),
  array['amount_changes', 'changes'],
  'the answer has the two lists and nothing else'
);
-- The fixture exercises both lists and the loan parts, so the equality above is not two empty lists.
select is(
  (select jsonb_array_length(changes) from rb_answers where step = 'plain'),
  3,
  'recurring_changes lists the three 20% changes (rent, cleaning, the dismissed vendor)'
);
select is(
  (select jsonb_array_length(amount) from rb_answers where step = 'plain'),
  5,
  'recurring_amount_changes lists those and the loan payment and the gas bill'
);
select is(
  (select e.x->>'changed_part' from rb_answers, jsonb_array_elements(whole->'amount_changes') e(x)
   where step = 'plain' and e.x->>'party_id' = pg_temp.id('northgate')::text),
  'escrow',
  'the loan payment carries its parts in the amount_changes half'
);

-- The owner dismisses one alert: both halves drop it, as both reads do.
select tests.authenticate_as('rb_owner');
select public.dismiss_recurring_alert('change', pg_temp.id('dis_12')::text);
insert into rb_answers values (
  'dismissed',
  public.recurring_changes('2026-12-09'),
  public.recurring_amount_changes('2026-12-09'),
  public.recurring_changes_both('2026-12-09')
);
select tests.clear_authentication();
reset role;

select is(
  (select whole from rb_answers where step = 'dismissed'),
  (select jsonb_build_object('changes', changes, 'amount_changes', amount) from rb_answers where step = 'dismissed'),
  'after a dismissal the one answer is still the two reads'' answers'
);
select is(
  (select jsonb_array_length(whole->'changes') + jsonb_array_length(whole->'amount_changes') from rb_answers where step = 'dismissed'),
  6,
  'and the dismissed alert is in neither half'
);

-- The default date is today in Israel, as in both reads.
select tests.authenticate_as('rb_owner');
select is(
  public.recurring_changes_both(),
  jsonb_build_object('changes', public.recurring_changes(), 'amount_changes', public.recurring_amount_changes()),
  'without a date it reads today, like the two reads'
);
select tests.clear_authentication();
reset role;

-- Access, as for the two reads.
select tests.authenticate_as('rb_outsider');
select is(
  public.recurring_changes_both('2026-12-09'),
  jsonb_build_object('changes', '[]'::jsonb, 'amount_changes', '[]'::jsonb),
  'another company''s member reads only their own company'
);
select tests.clear_authentication();
reset role;

select tests.authenticate_as('rb_nobody');
select throws_ok(
  $$select public.recurring_changes_both('2026-12-09')$$,
  '42501',
  null,
  'a member of no company is refused'
);
select tests.clear_authentication();
reset role;
set local role anon;
select throws_ok(
  $$select public.recurring_changes_both('2026-12-09')$$,
  '42501',
  null,
  'anon cannot read it'
);
reset role;
select ok(
  has_function_privilege('authenticated', 'public.recurring_changes_both(date)', 'execute')
    and not has_function_privilege('anon', 'public.recurring_changes_both(date)', 'execute')
    and (select provolatile = 's' and prosecdef from pg_proc where oid = 'public.recurring_changes_both(date)'::regprocedure),
  'authenticated may call it, anon may not, and it is stable and security definer'
);

select * from finish();
rollback;
