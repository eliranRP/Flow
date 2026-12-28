-- FLOW-1447: answer_loan_escrow_change accepts an escrow of 0, the table's floor, and a second
-- answer of 0 on the same date still returns the change it replaced. Invented names, @example.com only.

begin;

select plan(6);

do $users$
begin
  perform tests.create_supabase_user('f1447z_owner', 'f1447z-owner@example.com');
end
$users$;

create temp table f1447z (label text primary key, id uuid);
grant all on f1447z to authenticated, service_role;
create temp table f1447z_out (label text primary key, body jsonb);
grant all on f1447z_out to authenticated, service_role;

create or replace function pg_temp.id(p_label text)
returns uuid language sql set search_path = '' as $$ select id from pg_temp.f1447z where label = p_label; $$;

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

grant execute on all functions in schema pg_temp to authenticated, service_role;

insert into f1447z (label, id) values
  ('co', tests.fixture_company('f1447z_owner', 'Example Escrow Zero Co'));

insert into public.loans (company_id, name, principal_minor, annual_rate_ppm, term_months, start_date, payment_minor,
  escrow_minor, currency, status)
values (pg_temp.id('co'), 'Example zero escrow', 20000000, 60000, 360, '2026-01-01', 169910, 50000, 'USD', 'open');
insert into f1447z (label, id) select 'loan', id from public.loans where name = 'Example zero escrow';

select pg_temp.as_user('f1447z_owner');
insert into f1447z_out (label, body)
values ('first', public.answer_loan_escrow_change(pg_temp.id('loan'), '2026-04-01', 0, 'Waived'));
reset role;

select is((select body -> 'before' from f1447z_out where label = 'first'), 'null'::jsonb,
  'an escrow of 0 is added, and no change is replaced');
select is(
  (select c.escrow_minor from public.loan_payment_changes c where c.loan_id = pg_temp.id('loan') and c.effective_date = '2026-04-01'),
  0::bigint, 'and the row stores 0');
select is(
  (select body ->> 'change_id' from f1447z_out where label = 'first'),
  (select c.id::text from public.loan_payment_changes c where c.loan_id = pg_temp.id('loan') and c.effective_date = '2026-04-01'),
  'and the answer returns that row''s id');

select pg_temp.as_user('f1447z_owner');
insert into f1447z_out (label, body)
values ('second', public.answer_loan_escrow_change(pg_temp.id('loan'), '2026-04-01', 0, 'Still waived'));
reset role;

select is(
  (select body -> 'before' from f1447z_out where label = 'second'),
  '{"effective_date": "2026-04-01", "escrow_minor": 0, "note": "Waived"}'::jsonb,
  'a second answer of 0 returns the change it replaced');
select is(
  (select count(*)::integer from public.loan_payment_changes c where c.loan_id = pg_temp.id('loan')),
  1, 'and still one change on the loan');
select is(
  (select c.note from public.loan_payment_changes c where c.loan_id = pg_temp.id('loan')),
  'Still waived', 'with the new note');

select * from finish();
rollback;
