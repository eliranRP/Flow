-- FLOW-1447: answer_loan_escrow_change trims a note the way save_loan_payment_change does, and a
-- change on one loan does not take another loan's change on the same date. Invented names and
-- figures, @example.com only.

begin;

select plan(6);

do $users$
begin
  perform tests.create_supabase_user('f1447t_owner', 'f1447t-owner@example.com');
end
$users$;

create temp table f1447t (label text primary key, id uuid);
grant all on f1447t to authenticated, service_role;
create or replace function pg_temp.id(p_label text)
returns uuid language sql set search_path = '' as $$ select id from pg_temp.f1447t where label = p_label; $$;
grant execute on function pg_temp.id(text) to authenticated, service_role;

insert into f1447t (label, id) values ('co', tests.fixture_company('f1447t_owner', 'Example Escrow Trim Co'));
insert into public.loans (company_id, name, principal_minor, annual_rate_ppm, term_months, start_date, payment_minor,
  escrow_minor, currency)
values
  (pg_temp.id('co'), 'Example Trim first', 20000000, 60000, 360, '2026-01-01', 169910, 50000, 'USD'),
  (pg_temp.id('co'), 'Example Trim second', 20000000, 60000, 360, '2026-01-01', 169910, 50000, 'USD');
insert into f1447t (label, id) select 'first', id from public.loans where name = 'Example Trim first';
insert into f1447t (label, id) select 'second', id from public.loans where name = 'Example Trim second';

select tests.authenticate_as('f1447t_owner');
select is(public.answer_loan_escrow_change(pg_temp.id('first'), '2026-03-01', 55000, '  Trimmed letter  ') ->> 'before',
  null, 'the first answer on the date replaces none');
reset role;
select is((select note from public.loan_payment_changes
  where loan_id = pg_temp.id('first') and effective_date = '2026-03-01'),
  'Trimmed letter', 'a note with surrounding spaces is stored trimmed');

select tests.authenticate_as('f1447t_owner');
select is(public.answer_loan_escrow_change(pg_temp.id('second'), '2026-03-01', 61000, 'Second loan') ->> 'before',
  null, 'the other loan''s answer on the same date replaces none');
reset role;
select is((select escrow_minor from public.loan_payment_changes
  where loan_id = pg_temp.id('first') and effective_date = '2026-03-01'),
  55000::bigint, 'the first loan keeps its own escrow');
select is((select escrow_minor from public.loan_payment_changes
  where loan_id = pg_temp.id('second') and effective_date = '2026-03-01'),
  61000::bigint, 'and the second loan keeps its own');
select is((select count(*)::integer from public.loan_payment_changes
  where loan_id in (pg_temp.id('first'), pg_temp.id('second'))),
  2, 'each loan has its own change on that date');

select * from finish();
rollback;
