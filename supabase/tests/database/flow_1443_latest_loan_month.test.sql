-- FLOW-1443 / FLOW-1439: a charge's loan is the one its latest loan month pays. A servicer that paid
-- two loans in October and one loan in November expects that November loan's payment, not the median
-- of the mixed months. Invented data only. Amounts are agorot.

begin;

select plan(6);

do $users$
begin
  perform tests.create_supabase_user('f1443m_owner', 'f1443m-owner@example.com');
end
$users$;

create temp table f1443m (label text primary key, id uuid);
grant all on f1443m to authenticated, service_role;
create or replace function pg_temp.id(p_label text)
returns uuid language sql as $$ select id from pg_temp.f1443m where label = p_label; $$;
grant execute on function pg_temp.id(text) to authenticated, service_role;

create or replace function pg_temp.charge(p_party text, p_today date)
returns text
language sql
as $$
  select c.pays_loan::text || '/' || c.typical_amount_minor
  from private.recurring_charges(pg_temp.id('co'), p_today, true, false) c
  where c.party_id = pg_temp.id(p_party);
$$;

insert into f1443m (label, id) values ('co', tests.fixture_company('f1443m_owner', 'Example Latest Loan Month LLC'));
insert into f1443m (label, id) values
  ('pine', tests.fixture_project(pg_temp.id('co'), 'Pine House')),
  ('utilities', tests.fixture_category(pg_temp.id('co'), 'Utilities'));

insert into public.suppliers (company_id, name) values (pg_temp.id('co'), 'Cedar Servicing');
insert into f1443m (label, id) select 'cedar', id from public.suppliers where company_id = pg_temp.id('co') and name = 'Cedar Servicing';

insert into public.loans (company_id, name, principal_minor, annual_rate_ppm, term_months, start_date, payment_minor,
  escrow_minor, currency, project_id)
values
  (pg_temp.id('co'), 'Pine first', 10000000, 60000, 360, '2026-07-01', 200000, 60000, 'ILS', pg_temp.id('pine')),
  (pg_temp.id('co'), 'Pine second', 10000000, 60000, 360, '2026-07-01', 180000, 40000, 'ILS', pg_temp.id('pine'));
insert into f1443m select 'pine_a', id from public.loans where name = 'Pine first';
insert into f1443m select 'pine_b', id from public.loans where name = 'Pine second';

-- July to October: Cedar pays both loans. November: only Pine first.
-- July is there so October already has three months of the charge.
create temp table f1443m_lines (label text, loan text, doc_date date, amount bigint);
insert into f1443m_lines values
  ('a07', 'pine_a', '2026-07-07', 205000),
  ('a08', 'pine_a', '2026-08-07', 205000),
  ('a09', 'pine_a', '2026-09-07', 205000),
  ('a10', 'pine_a', '2026-10-07', 205000),
  ('a11', 'pine_a', '2026-11-07', 205000),
  ('b07', 'pine_b', '2026-07-08', 185000),
  ('b08', 'pine_b', '2026-08-08', 185000),
  ('b09', 'pine_b', '2026-09-08', 185000),
  ('b10', 'pine_b', '2026-10-08', 185000);

insert into f1443m (label, id)
select l.label, tests.fixture_line(pg_temp.id('co'), 'f1443m:' || l.label, l.amount, 'expense', pg_temp.id('pine'),
  pg_temp.id('utilities'), l.doc_date)
from f1443m_lines l;
update public.transactions t set supplier_id = pg_temp.id('cedar')
from f1443m_lines l where t.id = pg_temp.id(l.label);

select tests.loan_split(pg_temp.id(l.label), pg_temp.id(l.loan), jsonb_build_array(
  jsonb_build_object('part', 'interest', 'amount_minor', 80000, 'scheduled_minor', 80000,
    'category_id', (select c.id from public.categories c where c.company_id = pg_temp.id('co') and c.kind = 'expense'
      and c.name = 'ריבית משכנתא')),
  jsonb_build_object('part', 'escrow', 'amount_minor', l.amount - 140000, 'scheduled_minor', case when l.loan = 'pine_a' then 60000 else 40000 end,
    'category_id', (select c.id from public.categories c where c.company_id = pg_temp.id('co') and c.kind = 'expense'
      and c.name = 'מסים וביטוח')),
  jsonb_build_object('part', 'principal', 'amount_minor', 60000, 'scheduled_minor', 60000,
    'category_id', (select c.id from public.categories c where c.company_id = pg_temp.id('co') and c.kind = 'expense'
      and c.name = 'תשלומי הלוואה'))))
from f1443m_lines l;

select is(pg_temp.charge('cedar', '2026-10-20'), 'true/-390000',
  'October: two loans that month keep the computed amount');
select is(pg_temp.charge('cedar', '2026-11-20'), 'true/-200000',
  'November: the latest loan month pays only Pine first, so the charge expects that payment');
select is(
  (select c.pays_loan from private.recurring_charges(pg_temp.id('co'), '2026-11-20', true, false) c
   where c.party_id = pg_temp.id('cedar')),
  true, 'and it is still a loan charge');

-- A later month with both loans again goes back to the computed amount.
insert into f1443m (label, id) values
  ('a12', tests.fixture_line(pg_temp.id('co'), 'f1443m:a12', 205000, 'expense', pg_temp.id('pine'),
    pg_temp.id('utilities'), '2026-12-07')),
  ('b12', tests.fixture_line(pg_temp.id('co'), 'f1443m:b12', 185000, 'expense', pg_temp.id('pine'),
    pg_temp.id('utilities'), '2026-12-08'));
update public.transactions set supplier_id = pg_temp.id('cedar') where id in (pg_temp.id('a12'), pg_temp.id('b12'));
select tests.loan_split(pg_temp.id('a12'), pg_temp.id('pine_a'), jsonb_build_array(
  jsonb_build_object('part', 'interest', 'amount_minor', 80000, 'scheduled_minor', 80000,
    'category_id', (select c.id from public.categories c where c.company_id = pg_temp.id('co') and c.kind = 'expense'
      and c.name = 'ריבית משכנתא')),
  jsonb_build_object('part', 'escrow', 'amount_minor', 65000, 'scheduled_minor', 60000,
    'category_id', (select c.id from public.categories c where c.company_id = pg_temp.id('co') and c.kind = 'expense'
      and c.name = 'מסים וביטוח')),
  jsonb_build_object('part', 'principal', 'amount_minor', 60000, 'scheduled_minor', 60000,
    'category_id', (select c.id from public.categories c where c.company_id = pg_temp.id('co') and c.kind = 'expense'
      and c.name = 'תשלומי הלוואה'))));
select tests.loan_split(pg_temp.id('b12'), pg_temp.id('pine_b'), jsonb_build_array(
  jsonb_build_object('part', 'interest', 'amount_minor', 80000, 'scheduled_minor', 80000,
    'category_id', (select c.id from public.categories c where c.company_id = pg_temp.id('co') and c.kind = 'expense'
      and c.name = 'ריבית משכנתא')),
  jsonb_build_object('part', 'escrow', 'amount_minor', 45000, 'scheduled_minor', 40000,
    'category_id', (select c.id from public.categories c where c.company_id = pg_temp.id('co') and c.kind = 'expense'
      and c.name = 'מסים וביטוח')),
  jsonb_build_object('part', 'principal', 'amount_minor', 60000, 'scheduled_minor', 60000,
    'category_id', (select c.id from public.categories c where c.company_id = pg_temp.id('co') and c.kind = 'expense'
      and c.name = 'תשלומי הלוואה'))));

select is(pg_temp.charge('cedar', '2026-12-20'), 'true/-390000',
  'December: both loans again, so the computed amount returns');
select is(
  (select count(distinct ls.loan_id)::integer
   from public.transactions t
   join private.loan_parts ls on ls.transaction_id = t.id
   where t.company_id = pg_temp.id('co') and t.supplier_id = pg_temp.id('cedar')
     and date_trunc('month', t.doc_date) = '2026-11-01'),
  1, 'November has one loan on Cedar''s lines');
select is(
  (select count(distinct ls.loan_id)::integer
   from public.transactions t
   join private.loan_parts ls on ls.transaction_id = t.id
   where t.company_id = pg_temp.id('co') and t.supplier_id = pg_temp.id('cedar')
     and date_trunc('month', t.doc_date) = '2026-10-01'),
  2, 'October has two');

select * from finish();
rollback;
