-- FLOW-1447: an escrow answer on the amount-changes screen is one call (20261213210137_flow_1447_escrow_answer.sql).
-- answer_loan_escrow_change must leave the same rows, return the same change id and the same change it replaced, and
-- fail the same way, as the two requests FLOW-1444 made (read loan_payment_changes, then save_loan_payment_change).
-- Each case runs the old pair on one loan and the RPC on a twin loan with the same changes, then compares them: no
-- existing change, an existing change on the same date, an existing change in another month, a closed loan, and an
-- outsider (42501). Invented names and figures, @example.com only.

begin;

select plan(26);

do $users$
begin
  perform tests.create_supabase_user('f1447_owner', 'f1447-owner@example.com');
  perform tests.create_supabase_user('f1447_other', 'f1447-other@example.com');
end
$users$;

create temp table f1447 (label text primary key, id uuid);
grant all on f1447 to authenticated, service_role;
create temp table f1447_out (label text primary key, body jsonb);
grant all on f1447_out to authenticated, service_role;

create or replace function pg_temp.id(p_label text)
returns uuid language sql set search_path = '' as $$ select id from pg_temp.f1447 where label = p_label; $$;

create or replace function pg_temp.out(p_label text)
returns jsonb language sql set search_path = '' as $$ select body from pg_temp.f1447_out where label = p_label; $$;

-- The loan's changes as the rows hold them, without ids and timestamps: what the two paths must leave alike.
create or replace function pg_temp.loan_state(p_loan text)
returns jsonb language sql stable set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object('effective_date', c.effective_date, 'escrow_minor', c.escrow_minor,
    'note', c.note) order by c.effective_date), '[]'::jsonb)
  from public.loan_payment_changes c where c.loan_id = pg_temp.id(p_loan);
$$;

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

-- The app's two requests, as FLOW-1444 made them: the change on the date is read through RLS, then saved by its id.
create or replace function pg_temp.old_pair(p_user text, p_loan text, p_date date, p_escrow bigint, p_note text)
returns jsonb
language plpgsql
as $$
declare
  prior record;
  rid uuid;
begin
  perform pg_temp.as_user(p_user);
  select c.id, c.effective_date, c.escrow_minor, c.note into prior
  from public.loan_payment_changes c
  where c.loan_id = pg_temp.id(p_loan) and c.effective_date = p_date;
  if prior.id is null then
    rid := public.save_loan_payment_change(pg_temp.id(p_loan), p_date, p_escrow, p_note);
  else
    rid := public.save_loan_payment_change(pg_temp.id(p_loan), p_date, p_escrow, p_note, prior.id);
  end if;
  return jsonb_build_object('change_id', rid, 'before', case when prior.id is null then null
    else jsonb_build_object('effective_date', prior.effective_date, 'escrow_minor', prior.escrow_minor, 'note', prior.note) end);
end;
$$;

-- The one call the app makes now.
create or replace function pg_temp.new_call(p_user text, p_loan text, p_date date, p_escrow bigint, p_note text)
returns jsonb
language plpgsql
as $$
begin
  perform pg_temp.as_user(p_user);
  return public.answer_loan_escrow_change(pg_temp.id(p_loan), p_date, p_escrow, p_note);
end;
$$;

create or replace function pg_temp.make_loan(p_label text, p_company text, p_status text default 'open', p_closed_on date default null)
returns void
language plpgsql
set search_path = ''
as $$
declare
  v uuid;
begin
  insert into public.loans (company_id, name, principal_minor, annual_rate_ppm, term_months, start_date, payment_minor,
    escrow_minor, currency, status, closed_on)
  values (pg_temp.id(p_company), 'Example ' || p_label, 20000000, 60000, 360, '2026-01-01', 169910, 50000, 'USD',
    p_status::public.loan_status, p_closed_on)
  returning id into v;
  insert into pg_temp.f1447 (label, id) values (p_label, v);
end;
$$;

-- A change the loan already has (written as the owner's own, before the answer).
create or replace function pg_temp.seed(p_loan text, p_label text, p_date date, p_escrow bigint, p_note text)
returns void
language plpgsql
set search_path = ''
as $$
declare
  v uuid;
begin
  insert into public.loan_payment_changes (company_id, loan_id, effective_date, escrow_minor, note)
  values ((select l.company_id from public.loans l where l.id = pg_temp.id(p_loan)), pg_temp.id(p_loan), p_date, p_escrow, p_note)
  returning id into v;
  insert into pg_temp.f1447 (label, id) values (p_label, v);
end;
$$;

grant execute on all functions in schema pg_temp to authenticated, service_role;

insert into f1447 (label, id) values
  ('co', tests.fixture_company('f1447_owner', 'Example Escrow Co')),
  ('co_b', tests.fixture_company('f1447_other', 'Example Other Escrow Co'));

-- Twin loans: each case has an _old loan (the two requests) and an _new loan (the RPC), with the same changes.
select pg_temp.make_loan('n_old', 'co');
select pg_temp.make_loan('n_new', 'co');
select pg_temp.make_loan('same_old', 'co');
select pg_temp.make_loan('same_new', 'co');
select pg_temp.make_loan('other_old', 'co');
select pg_temp.make_loan('other_new', 'co');
select pg_temp.make_loan('closed_old', 'co', 'closed', '2026-06-30');
select pg_temp.make_loan('closed_new', 'co', 'closed', '2026-06-30');

select pg_temp.seed('same_old', 'same_old_chg', '2026-12-01', 70000, 'Servicer letter');
select pg_temp.seed('same_new', 'same_new_chg', '2026-12-01', 70000, 'Servicer letter');
select pg_temp.seed('other_old', 'other_old_chg', '2026-11-01', 60000, null);
select pg_temp.seed('other_new', 'other_new_chg', '2026-11-01', 60000, null);

-- 1. No existing change: both add one.
insert into f1447_out (label, body) values ('n_old', pg_temp.old_pair('f1447_owner', 'n_old', '2026-03-01', 55000, 'Escrow letter'));
reset role;
insert into f1447_out (label, body) values ('n_new', pg_temp.new_call('f1447_owner', 'n_new', '2026-03-01', 55000, 'Escrow letter'));
reset role;
select is(pg_temp.loan_state('n_new'), pg_temp.loan_state('n_old'), 'no change: the RPC leaves the rows the two requests leave');
select is(pg_temp.loan_state('n_new'),
  '[{"effective_date": "2026-03-01", "escrow_minor": 55000, "note": "Escrow letter"}]'::jsonb,
  'no change: one change is added on the date');
select is(pg_temp.out('n_new')->'before', pg_temp.out('n_old')->'before', 'no change: both report no change replaced');
select is(pg_temp.out('n_new')->'before', 'null'::jsonb, 'no change: the RPC returns before as null');
select is(pg_temp.out('n_new')->>'change_id',
  (select c.id::text from public.loan_payment_changes c where c.loan_id = pg_temp.id('n_new') and c.effective_date = '2026-03-01'),
  'no change: the change id is the row added');
select is(pg_temp.out('n_old')->>'change_id',
  (select c.id::text from public.loan_payment_changes c where c.loan_id = pg_temp.id('n_old') and c.effective_date = '2026-03-01'),
  'no change: the two requests return the same kind of id');

-- 2. An existing change on the same date (the owner's): it is changed, not replaced, and its id comes back.
insert into f1447_out (label, body) values ('same_old', pg_temp.old_pair('f1447_owner', 'same_old', '2026-12-01', 81226, 'Update note'));
reset role;
insert into f1447_out (label, body) values ('same_new', pg_temp.new_call('f1447_owner', 'same_new', '2026-12-01', 81226, 'Update note'));
reset role;
select is(pg_temp.loan_state('same_new'), pg_temp.loan_state('same_old'), 'same date: the RPC leaves the rows the two requests leave');
select is(pg_temp.loan_state('same_new'),
  '[{"effective_date": "2026-12-01", "escrow_minor": 81226, "note": "Update note"}]'::jsonb,
  'same date: the change on the date takes the new escrow and note');
select is(pg_temp.out('same_new')->'before', pg_temp.out('same_old')->'before', 'same date: both report the change they replaced');
select is(pg_temp.out('same_new')->'before',
  '{"effective_date": "2026-12-01", "escrow_minor": 70000, "note": "Servicer letter"}'::jsonb,
  'same date: the RPC returns the change as it was, for ביטול');
select is(pg_temp.out('same_new')->>'change_id', pg_temp.id('same_new_chg')::text,
  'same date: the RPC returns the id of the change it changed');

-- 3. An existing change in another month: that one is left as it is, and the answer adds its own.
insert into f1447_out (label, body) values ('other_old', pg_temp.old_pair('f1447_owner', 'other_old', '2026-12-01', 81226, 'Update note'));
reset role;
insert into f1447_out (label, body) values ('other_new', pg_temp.new_call('f1447_owner', 'other_new', '2026-12-01', 81226, 'Update note'));
reset role;
select is(pg_temp.loan_state('other_new'), pg_temp.loan_state('other_old'), 'another month: the RPC leaves the rows the two requests leave');
select is(pg_temp.loan_state('other_new'),
  '[{"effective_date": "2026-11-01", "escrow_minor": 60000, "note": null}, {"effective_date": "2026-12-01", "escrow_minor": 81226, "note": "Update note"}]'::jsonb,
  'another month: the November change is as it was, and December is added');
select is(pg_temp.out('other_new')->'before', 'null'::jsonb, 'another month: the RPC returns before as null');
select ok(
  pg_temp.out('other_old')->>'change_id' = (select c.id::text from public.loan_payment_changes c
    where c.loan_id = pg_temp.id('other_old') and c.effective_date = '2026-12-01')
  and pg_temp.out('other_new')->>'change_id' = (select c.id::text from public.loan_payment_changes c
    where c.loan_id = pg_temp.id('other_new') and c.effective_date = '2026-12-01'),
  'another month: each returns the id of the row added on the date');

-- 4. A closed loan takes the change, as the two requests do (no status check on either).
insert into f1447_out (label, body) values ('closed_old', pg_temp.old_pair('f1447_owner', 'closed_old', '2026-06-01', 45000, null));
reset role;
insert into f1447_out (label, body) values ('closed_new', pg_temp.new_call('f1447_owner', 'closed_new', '2026-06-01', 45000, null));
reset role;
select is(pg_temp.loan_state('closed_new'), pg_temp.loan_state('closed_old'), 'closed loan: the RPC leaves the rows the two requests leave');
select is(pg_temp.loan_state('closed_new'),
  '[{"effective_date": "2026-06-01", "escrow_minor": 45000, "note": null}]'::jsonb,
  'closed loan: the change is added as before');
select is(pg_temp.out('closed_new')->'before', pg_temp.out('closed_old')->'before', 'closed loan: both report no change replaced');

-- 5. An outsider: another company's user gets 42501 from both, and nothing is written.
select pg_temp.as_user('f1447_other');
select throws_ok(
  $q$ select pg_temp.old_pair('f1447_other', 'same_old', '2026-12-01', 1000, null) $q$,
  '42501', 'forbidden', 'the two requests: another company''s loan is forbidden');
reset role;
select pg_temp.as_user('f1447_other');
select throws_ok(
  $q$ select pg_temp.new_call('f1447_other', 'same_new', '2026-12-01', 1000, null) $q$,
  '42501', 'forbidden', 'the RPC: another company''s loan is forbidden');
reset role;
select is(pg_temp.loan_state('same_new'), pg_temp.loan_state('same_old'), 'the outsider''s refused answers leave the loan as it was');

-- 6. Who may call it.
select ok(has_function_privilege('authenticated', 'public.answer_loan_escrow_change(uuid,date,bigint,text)', 'execute'),
  'authenticated answers an escrow change');
select ok(not has_function_privilege('anon', 'public.answer_loan_escrow_change(uuid,date,bigint,text)', 'execute')
  and not has_function_privilege('service_role', 'public.answer_loan_escrow_change(uuid,date,bigint,text)', 'execute'),
  'anon and the service role do not');
select ok(not exists (
  select 1 from pg_proc p, aclexplode(p.proacl) a
  where p.oid = 'public.answer_loan_escrow_change(uuid,date,bigint,text)'::regprocedure and a.grantee = 0),
  'PUBLIC has no grant on it');
select ok((select p.prosecdef and exists (select 1 from unnest(p.proconfig) c where c like 'search_path=%')
  from pg_proc p where p.oid = 'public.answer_loan_escrow_change(uuid,date,bigint,text)'::regprocedure),
  'it is security definer with a fixed search_path');
select ok(not has_table_privilege('authenticated', 'public.loan_payment_changes', 'insert')
  and not has_table_privilege('authenticated', 'public.loan_payment_changes', 'update'),
  'and the table is still written only through the functions');

select * from finish();
rollback;
