-- FLOW-1447 edges: answer_loan_escrow_change is the amount-changes screen's one write.
-- The acceptance file checks it against the old read-and-write. These checks pin the refusals
-- and the note rules that write shares with save_loan_payment_change: a viewer, a demand loan,
-- a date before the start, a negative escrow, a blank or overlong note, an unknown loan, the
-- 120-change cap, and a second answer on the same date. Invented names and figures, @example.com only.

begin;

select plan(18);

do $users$
begin
  perform tests.create_supabase_user('f1447e_owner', 'f1447e-owner@example.com');
  perform tests.create_supabase_user('f1447e_viewer', 'f1447e-viewer@example.com');
  perform tests.create_supabase_user('f1447e_editor', 'f1447e-editor@example.com');
  perform tests.create_supabase_user('f1447e_nobody', 'f1447e-nobody@example.com');
end
$users$;

create temp table f1447e (label text primary key, id uuid);
grant all on f1447e to authenticated, service_role;

create or replace function pg_temp.id(p_label text)
returns uuid language sql set search_path = '' as $$ select id from pg_temp.f1447e where label = p_label; $$;

create or replace function pg_temp.as_user(p_user text)
returns void
language plpgsql
as $$
declare
  uid uuid := tests.get_supabase_uid(p_user);
begin
  perform set_config('role', 'authenticated', true);
  perform set_config('request.jwt.claim.sub', uid::text, true);
  perform set_config('request.jwt.claim.role', 'authenticated', true);
  perform set_config('request.jwt.claims', jsonb_build_object('sub', uid, 'role', 'authenticated', 'aal', 'aal1')::text, true);
end;
$$;

create or replace function pg_temp.answer(p_user text, p_loan text, p_date date, p_escrow bigint, p_note text)
returns jsonb
language plpgsql
as $$
begin
  perform pg_temp.as_user(p_user);
  return public.answer_loan_escrow_change(pg_temp.id(p_loan), p_date, p_escrow, p_note);
end;
$$;

grant execute on all functions in schema pg_temp to authenticated, service_role;

insert into f1447e (label, id) values ('co', tests.fixture_company('f1447e_owner', 'Example Escrow Edges Co'));
insert into public.company_members (company_id, user_id, role) values
  (pg_temp.id('co'), tests.get_supabase_uid('f1447e_viewer'), 'viewer'),
  (pg_temp.id('co'), tests.get_supabase_uid('f1447e_editor'), 'editor');
insert into public.active_companies (user_id, company_id) values
  (tests.get_supabase_uid('f1447e_viewer'), pg_temp.id('co')),
  (tests.get_supabase_uid('f1447e_editor'), pg_temp.id('co'));

insert into public.loans (company_id, name, principal_minor, annual_rate_ppm, term_months, start_date, payment_minor,
  escrow_minor, currency)
values (pg_temp.id('co'), 'Example Edges mortgage', 20000000, 60000, 360, '2026-01-01', 169910, 50000, 'USD');
insert into f1447e (label, id) select 'loan', id from public.loans where name = 'Example Edges mortgage';

insert into public.loans (company_id, name, principal_minor, annual_rate_ppm, term_months, start_date, payment_minor,
  escrow_minor, currency, kind)
values (pg_temp.id('co'), 'Example Edges demand', 5000000, 0, null, '2026-01-01', null, 0, 'USD', 'demand');
insert into f1447e (label, id) select 'demand', id from public.loans where name = 'Example Edges demand';

insert into public.loans (company_id, name, principal_minor, annual_rate_ppm, term_months, start_date, payment_minor,
  escrow_minor, currency)
values (pg_temp.id('co'), 'Example Edges cap', 20000000, 60000, 360, '2026-01-01', 169910, 50000, 'USD');
insert into f1447e (label, id) select 'cap', id from public.loans where name = 'Example Edges cap';

-- 1. A viewer of the company cannot answer; an editor can.
select pg_temp.as_user('f1447e_viewer');
select throws_ok(
  format('select public.answer_loan_escrow_change(%L, ''2026-03-01'', 55000, null)', pg_temp.id('loan')),
  '42501', 'forbidden', 'a viewer cannot answer an escrow change');
reset role;
select is((select count(*)::integer from public.loan_payment_changes where loan_id = pg_temp.id('loan')), 0,
  'and the viewer wrote nothing');
select is(pg_temp.answer('f1447e_editor', 'loan', '2026-03-01', 55000, 'Editor letter') ->> 'before', null,
  'an editor answers, and a first change replaces none');
reset role;
select is((select escrow_minor from public.loan_payment_changes where loan_id = pg_temp.id('loan')), 55000::bigint,
  'the editor''s escrow is stored');

-- 2. A second answer on the same date returns the change it replaced.
select is(pg_temp.answer('f1447e_owner', 'loan', '2026-03-01', 61000, 'Second letter') -> 'before' ->> 'escrow_minor',
  '55000', 'a second answer returns the escrow it replaced');
reset role;
select is((select count(*)::integer from public.loan_payment_changes where loan_id = pg_temp.id('loan')), 1,
  'and still one change on that date');

-- 3. A blank note is stored as none; a note past 200 characters is refused.
select is(pg_temp.answer('f1447e_owner', 'loan', '2026-04-01', 52000, '   ') ->> 'change_id' is not null, true,
  'a blank note is accepted');
reset role;
select is((select note from public.loan_payment_changes
  where loan_id = pg_temp.id('loan') and effective_date = '2026-04-01'), null,
  'and stored as no note');
select pg_temp.as_user('f1447e_owner');
select throws_ok(
  format('select public.answer_loan_escrow_change(%L, ''2026-05-01'', 52000, %L)', pg_temp.id('loan'), repeat('n', 201)),
  '23514', null, 'a note past 200 characters is refused');
reset role;

-- 4. The table checks: demand loan, date before the start, negative escrow.
select pg_temp.as_user('f1447e_owner');
select throws_ok(
  format('select public.answer_loan_escrow_change(%L, ''2026-06-01'', 1000, null)', pg_temp.id('demand')),
  '23514', 'a demand loan has no escrow', 'a demand loan is refused');
select throws_ok(
  format('select public.answer_loan_escrow_change(%L, ''2025-12-01'', 1000, null)', pg_temp.id('loan')),
  '23514', 'payment change before the loan start', 'a date before the loan start is refused');
select throws_ok(
  format('select public.answer_loan_escrow_change(%L, ''2026-06-01'', -1, null)', pg_temp.id('loan')),
  '23514', null, 'a negative escrow is refused');
reset role;
select is((select count(*)::integer from public.loan_payment_changes
  where loan_id = pg_temp.id('loan') and effective_date in ('2025-12-01', '2026-06-01')), 0,
  'and those refused answers wrote nothing');

-- 5. An unknown loan, and a user with no company.
select pg_temp.as_user('f1447e_owner');
select throws_ok(
  $$select public.answer_loan_escrow_change(gen_random_uuid(), '2026-06-01', 1000, null)$$,
  '42501', 'forbidden', 'an unknown loan is forbidden');
reset role;
select pg_temp.as_user('f1447e_nobody');
select throws_ok(
  format('select public.answer_loan_escrow_change(%L, ''2026-06-01'', 1000, null)', pg_temp.id('loan')),
  '42501', 'forbidden', 'a user with no company is forbidden');
reset role;

-- 6. At most 120 changes: the 121st is refused, a date that already has one still updates.
insert into public.loan_payment_changes (company_id, loan_id, effective_date, escrow_minor)
select pg_temp.id('co'), pg_temp.id('cap'), ('2026-02-01'::date + make_interval(months => n))::date, 50000
from generate_series(0, 119) n;
select is((select count(*)::integer from public.loan_payment_changes where loan_id = pg_temp.id('cap')), 120,
  'a loan takes 120 changes');
select pg_temp.as_user('f1447e_owner');
select throws_ok(
  format('select public.answer_loan_escrow_change(%L, ''2040-01-01'', 1000, null)', pg_temp.id('cap')),
  '23514', 'too many payment changes', 'the 121st answer is refused');
select is(public.answer_loan_escrow_change(pg_temp.id('cap'), '2026-02-01', 51000, null) ->> 'change_id',
  (select c.id::text from public.loan_payment_changes c
    where c.loan_id = pg_temp.id('cap') and c.effective_date = '2026-02-01'),
  'an answer on a date that already has a change still updates it');
reset role;

select * from finish();
rollback;
