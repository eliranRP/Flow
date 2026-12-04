-- FLOW-1423: confirm_loan_split_review confirms a loan's flagged payments as correct
-- (20261204153656_flow_1423_confirm_loan_review.sql). An editor clears the lines whose parts pass the loan rules
-- and keeps the flag on one they refuse; a viewer, another company and anon are refused and change nothing; the
-- books-closed lock refuses the whole call. loan_split_review_clearable answers how many the confirm would clear,
-- and changes nothing. Invented names and figures, @example.com only. Dates follow
-- current_date.

begin;

select plan(28);

do $users$
begin
  perform tests.create_supabase_user('f1423_owner', 'f1423-owner@example.com');
  perform tests.create_supabase_user('f1423_editor', 'f1423-editor@example.com');
  perform tests.create_supabase_user('f1423_viewer', 'f1423-viewer@example.com');
  perform tests.create_supabase_user('f1423_other', 'f1423-other@example.com');
end
$users$;

create temp table f1423 (label text primary key, id uuid);
grant all on f1423 to anon, authenticated, service_role;

create or replace function pg_temp.id(p_label text)
returns uuid language sql set search_path = '' as $$ select id from pg_temp.f1423 where label = p_label; $$;

-- The closed date is the last day of month -5; shut is a day before it, open days after it.
create or replace function pg_temp.m1(k integer)
returns date language sql set search_path = '' as $$
  select (date_trunc('month', current_date) + make_interval(months => k))::date;
$$;
create or replace function pg_temp.closed()
returns date language sql set search_path = '' as $$ select pg_temp.m1(-5) - 1; $$;

-- How many of a line's parts wait for review.
create or replace function pg_temp.flagged(p_label text)
returns integer language sql set search_path = '' as $$
  select count(*)::integer from private.loan_parts s where s.transaction_id = pg_temp.id(p_label) and s.needs_review;
$$;

-- A line of A's on the loan, split into its three parts (the loan's own part categories) adding up to it.
-- p_flag: flagged after the split, as a re-sync would flag it. p_off: the parts add up to the line plus this,
-- stored flagged (as a re-sync that changed the amount leaves them).
create or replace function pg_temp.loan_line(p_label text, p_loan text, p_date date, p_flag boolean, p_off bigint default 0)
returns void language plpgsql set search_path = '' as $$
declare
  line uuid;
begin
  line := tests.fixture_line(pg_temp.id('co'), 'f1423:' || p_label, 100000, 'expense', null, null, p_date, 'USD');
  insert into pg_temp.f1423 (label, id) values (p_label, line);
  perform tests.loan_split(line, pg_temp.id(p_loan), (
    select jsonb_agg(jsonb_build_object('part', v.part, 'amount_minor', v.amount, 'scheduled_minor', v.amount,
      'needs_review', p_off <> 0,
      'category_id', (select c.id from public.categories c where c.company_id = pg_temp.id('co')
        and c.loan_part::text = v.part order by c.sort_order limit 1)))
    from (values ('interest', 50000::bigint), ('escrow', 10000::bigint), ('principal', 40000 + p_off)) as v(part, amount)
  ));
  if p_flag and p_off = 0 then
    perform tests.loan_split_review(line, true);
  end if;
end; $$;

create or replace function pg_temp.new_loan(p_label text, p_name text)
returns void language plpgsql set search_path = '' as $$
declare
  loan uuid;
begin
  insert into public.loans (company_id, name, principal_minor, annual_rate_ppm, term_months,
    start_date, payment_minor, escrow_minor, currency)
  values (pg_temp.id('co'), p_name, 10000000, 60000, 360, pg_temp.m1(-12), 100000, 10000, 'USD')
  returning id into loan;
  insert into pg_temp.f1423 (label, id) values (p_label, loan);
end; $$;
grant execute on all functions in schema pg_temp to anon, authenticated, service_role;

-- Company A (an owner, an editor, a viewer) and company B.
insert into f1423 (label, id) values
  ('co', tests.fixture_company('f1423_owner', 'Example Confirm Loan Co')),
  ('co_b', tests.fixture_company('f1423_other', 'Example Other Loan Co'));
insert into public.company_members (company_id, user_id, role) values
  (pg_temp.id('co'), tests.get_supabase_uid('f1423_editor'), 'editor'),
  (pg_temp.id('co'), tests.get_supabase_uid('f1423_viewer'), 'viewer');

-- The loan: good is flagged with parts that add up; bad's parts are 5.00 over the line; fine is not flagged;
-- gone is flagged but removed, so it does not count.
select pg_temp.new_loan('loan', 'Example Bank mortgage');
select pg_temp.loan_line('good', 'loan', pg_temp.m1(-2) + 1, true);
select pg_temp.loan_line('bad', 'loan', pg_temp.m1(-1) + 1, true, 500);
select pg_temp.loan_line('fine', 'loan', pg_temp.m1(-3) + 1, false);
select pg_temp.loan_line('gone', 'loan', pg_temp.m1(-3) + 2, true);
update public.transactions set removed_at = now() where id = pg_temp.id('gone');

-- 1. Who may call it.
select ok(has_function_privilege('authenticated', 'public.confirm_loan_split_review(uuid)', 'execute'),
  'the app (authenticated) may call confirm_loan_split_review');
select ok(not has_function_privilege('anon', 'public.confirm_loan_split_review(uuid)', 'execute')
  and not has_function_privilege('service_role', 'public.confirm_loan_split_review(uuid)', 'execute'),
  'anon and the service role may not');
select ok(has_function_privilege('authenticated', 'public.loan_split_review_clearable(uuid)', 'execute')
  and not has_function_privilege('anon', 'public.loan_split_review_clearable(uuid)', 'execute')
  and not has_function_privilege('service_role', 'public.loan_split_review_clearable(uuid)', 'execute'),
  'the app may ask how many it can clear; anon and the service role may not');
select ok(not has_function_privilege('authenticated', 'public.clear_loan_split_review(uuid)', 'execute'),
  'the one-line clear stays revoked from the app');

select tests.clear_authentication();
select throws_ok(format('select public.confirm_loan_split_review(%L)', pg_temp.id('loan')), '42501', null,
  'anon is refused');
reset role;

select tests.authenticate_as('f1423_viewer');
select throws_ok(format('select public.confirm_loan_split_review(%L)', pg_temp.id('loan')), '42501', 'forbidden',
  'a viewer is refused with forbidden');
reset role;
select throws_ok(format('select public.loan_split_review_clearable(%L)', pg_temp.id('loan')), '42501', 'forbidden',
  'and is not asked how many it can clear');
reset role;
select is(pg_temp.flagged('good') + pg_temp.flagged('bad'), 6, 'and the flags stay');

select tests.authenticate_as('f1423_other');
select throws_ok(format('select public.loan_split_review_clearable(%L)', pg_temp.id('loan')), '42501', 'forbidden',
  'another company''s owner is not told how many it can clear');
select throws_ok(format('select public.confirm_loan_split_review(%L)', pg_temp.id('loan')), '42501', 'forbidden',
  'another company''s owner is refused with forbidden');
select throws_ok(format('select public.confirm_loan_split_review(%L)', gen_random_uuid()), '42501', 'forbidden',
  'a loan that is not there is refused the same way');
reset role;
select is(pg_temp.flagged('good') + pg_temp.flagged('bad'), 6, 'and the flags stay');

-- 2. The editor asks first: of the two flagged lines (gone is not counted) one can clear, and asking clears nothing.
select tests.authenticate_as('f1423_editor');
select is(public.loan_split_review_clearable(pg_temp.id('loan')),
  jsonb_build_object('loan_id', pg_temp.id('loan'), 'flagged', 2, 'clearable', 1),
  'the editor is told one of the two flagged payments can be confirmed');
reset role;
select is(pg_temp.flagged('good') + pg_temp.flagged('bad'), 6, 'asking clears nothing');

-- The editor confirms: good clears, bad keeps its flag, gone is not touched.
select tests.authenticate_as('f1423_editor');
select is(public.confirm_loan_split_review(pg_temp.id('loan')) - 'loan_id', '{"confirmed": 1, "left": 1}'::jsonb,
  'an editor confirms the line whose parts add up and leaves the one they do not');
reset role;
select is(pg_temp.flagged('good'), 0, 'the confirmed line waits no more');
select is(pg_temp.flagged('bad'), 3, 'the line the loan rules refuse keeps its flag');
select is(pg_temp.flagged('gone'), 3, 'a removed line is not touched');
select is((select b.flagged_parts from public.loan_balances b where b.loan_id = pg_temp.id('loan')), 3,
  'the loans list counts only the line left');
select is(
  (select b.balance_minor from public.loan_balances b where b.loan_id = pg_temp.id('loan')),
  10000000::bigint - 80000,
  'the confirmed line''s principal now counts in the balance'
);

select tests.authenticate_as('f1423_owner');
select is(public.confirm_loan_split_review(pg_temp.id('loan')), jsonb_build_object('loan_id', pg_temp.id('loan'), 'confirmed', 0, 'left', 1),
  'a second tap (or a second device) clears nothing more');
select is(public.loan_split_review_clearable(pg_temp.id('loan')) - 'loan_id', '{"flagged": 1, "clearable": 0}'::jsonb,
  'and the line left is not one it can clear');
reset role;

-- 3. The books are closed: a flagged line in the closed period refuses the whole call.
select pg_temp.new_loan('loan2', 'Example Bridge loan');
select pg_temp.loan_line('shut', 'loan2', pg_temp.closed() - 10, true);
select pg_temp.loan_line('open', 'loan2', pg_temp.m1(-2) + 5, true);
update public.companies set books_closed_through = pg_temp.closed() where id = pg_temp.id('co');

select tests.authenticate_as('f1423_owner');
select throws_ok(format('select public.confirm_loan_split_review(%L)', pg_temp.id('loan2')), 'P0001',
  'the books are closed through ' || to_char(pg_temp.closed(), 'YYYY-MM-DD'),
  'a flagged line in the closed period refuses the confirm');
select is(public.loan_split_review_clearable(pg_temp.id('loan2')) - 'loan_id', '{"flagged": null, "clearable": 0}'::jsonb,
  'so it can clear none of them');
reset role;
select is(pg_temp.flagged('shut') + pg_temp.flagged('open'), 6, 'nothing is cleared, the open line included');

select tests.authenticate_as('f1423_editor');
select throws_ok(format('select public.confirm_loan_split_review(%L)', pg_temp.id('loan2')), 'P0001',
  'the books are closed through ' || to_char(pg_temp.closed(), 'YYYY-MM-DD'),
  'the editor is refused the same way');
reset role;

-- Company B's closed date does not reach A's loan.
update public.companies set books_closed_through = null where id = pg_temp.id('co');
update public.companies set books_closed_through = current_date where id = pg_temp.id('co_b');
select tests.authenticate_as('f1423_owner');
select is(public.confirm_loan_split_review(pg_temp.id('loan2')) - 'loan_id', '{"confirmed": 2, "left": 0}'::jsonb,
  'with the date moved back both lines are confirmed, whatever another company closed');
reset role;
select is(pg_temp.flagged('shut') + pg_temp.flagged('open'), 0, 'and neither waits any more');

select * from finish();
rollback;
