-- FLOW-1435: a loan's escrow from an effective date (20261205113111_flow_1435_loan_payment_changes.sql). The MCP write
-- adds, replays, refuses and undoes a change; the stored schedule moves only the rows from its date on; the reads
-- (mcp_list_loans, the outlooks' escrow ahead, Jev's candidates) carry it; the app's two writes keep to the caller's
-- company; attached payments keep their parts. Invented names and figures, @example.com only.

begin;

select plan(39);

do $users$
begin
  perform tests.create_supabase_user('f1435_owner', 'f1435-owner@example.com');
  perform tests.create_supabase_user('f1435_other', 'f1435-other@example.com');
  perform tests.create_supabase_user('f1435_viewer', 'f1435-viewer@example.com');
end
$users$;

create temp table f1435 (label text primary key, id uuid);
grant all on f1435 to authenticated, service_role;
create temp table f1435_out (label text primary key, body jsonb);
grant all on f1435_out to authenticated, service_role;

create or replace function pg_temp.id(p_label text)
returns uuid language sql set search_path = '' as $$ select id from pg_temp.f1435 where label = p_label; $$;

create or replace function pg_temp.out(p_label text)
returns jsonb language sql set search_path = '' as $$ select body from pg_temp.f1435_out where label = p_label; $$;

-- A schedule row as interest/escrow/principal/payment.
create or replace function pg_temp.row_on(p_loan text, p_due date)
returns text language sql set search_path = '' as $$
  select s.interest_minor || '/' || s.escrow_minor || '/' || s.principal_minor || '/' || s.payment_minor
  from public.loan_schedule_rows s where s.loan_id = pg_temp.id(p_loan) and s.due_date = p_due;
$$;

create or replace function pg_temp.as_user(p_user text, p_token text default null)
returns void
language plpgsql
as $$
declare
  uid uuid := tests.get_supabase_uid(p_user);
begin
  perform set_config('role', 'authenticated', true);
  perform set_config('request.jwt.claim.sub', uid::text, true);
  perform set_config('request.jwt.claim.role', 'authenticated', true);
  perform set_config('request.jwt.claims', (jsonb_build_object('sub', uid, 'role', 'authenticated', 'aal', 'aal1')
    || case when p_token is null then '{}'::jsonb else jsonb_build_object('mcp_tid', pg_temp.id(p_token)) end)::text, true);
end;
$$;
grant execute on all functions in schema pg_temp to authenticated, service_role;

insert into f1435 (label, id) values
  ('co', tests.fixture_company('f1435_owner', 'Example Escrow Co')),
  ('co_b', tests.fixture_company('f1435_other', 'Example Other Escrow Co'));

-- 200,000.00 at 6% over 360 months from 2026-01-01: principal and interest 1,199.10, escrow 500.00. A demand loan
-- beside it; B has a loan of its own.
with made as (
  insert into public.loans (company_id, name, principal_minor, annual_rate_ppm, term_months, start_date, payment_minor,
    escrow_minor, currency)
  values (pg_temp.id('co'), 'Example Bank mortgage', 20000000, 60000, 360, '2026-01-01', 169910, 50000, 'USD')
  returning id
)
insert into f1435 (label, id) select 'loan', id from made;
with made as (
  insert into public.loans (company_id, name, principal_minor, annual_rate_ppm, term_months, start_date, payment_minor,
    escrow_minor, currency, kind)
  values (pg_temp.id('co'), 'Example Partner', 5000000, 0, null, '2026-01-01', null, 0, 'USD', 'demand')
  returning id
)
insert into f1435 (label, id) select 'demand', id from made;
with made as (
  insert into public.loans (company_id, name, principal_minor, annual_rate_ppm, term_months, start_date, payment_minor,
    escrow_minor, currency)
  values (pg_temp.id('co_b'), 'Example Other mortgage', 20000000, 60000, 360, '2026-01-01', 169910, 50000, 'USD')
  returning id
)
insert into f1435 (label, id) select 'loan_b', id from made;

-- A May payment attached on the schedule's parts, before any change.
insert into f1435 (label, id)
values ('may', tests.fixture_line(pg_temp.id('co'), 'f1435:may', 169910, 'expense', null, null, '2026-05-01', 'USD'));
select tests.loan_split(pg_temp.id('may'), pg_temp.id('loan'), (
  select jsonb_agg(jsonb_build_object('part', v.part, 'amount_minor', v.amount, 'scheduled_minor', v.amount,
    'category_id', (select c.id from public.categories c where c.company_id = pg_temp.id('co')
      and c.loan_part::text = v.part order by c.sort_order limit 1)))
  from (values ('interest', 99003::bigint), ('escrow', 50000::bigint), ('principal', 20907::bigint)) as v(part, amount)));
insert into f1435_out (label, body)
select 'may_parts', jsonb_agg(jsonb_build_array(s.part, s.amount_minor) order by s.part)
from private.loan_parts s where s.transaction_id = pg_temp.id('may');
insert into f1435_out (label, body)
select 'before', jsonb_build_object('may', pg_temp.row_on('loan', '2026-05-01'), 'june', pg_temp.row_on('loan', '2026-06-01'));

select public.store_mcp_credential(tests.get_supabase_uid('f1435_owner'), 'hash-f1435-write-0001',
  array['read','write'], now() + interval '90 days', 'pepper-1');
insert into f1435 (label, id) select 'write', id from private.mcp_credentials where token_hash = 'hash-f1435-write-0001';

-- 1. Who may write.
select ok(not has_table_privilege('authenticated', 'public.loan_payment_changes', 'insert')
  and not has_table_privilege('authenticated', 'public.loan_payment_changes', 'update')
  and not has_table_privilege('authenticated', 'public.loan_payment_changes', 'delete'),
  'a client writes the changes only through the functions');
select ok(has_function_privilege('authenticated', 'public.mcp_set_loan_payment(text,uuid,date,bigint,text,bigint)', 'execute')
  and not has_function_privilege('anon', 'public.mcp_set_loan_payment(text,uuid,date,bigint,text,bigint)', 'execute')
  and not has_function_privilege('service_role', 'public.mcp_set_loan_payment(text,uuid,date,bigint,text,bigint)', 'execute'),
  'authenticated calls the MCP write; anon and the service role do not');

-- 2. The write and its replay.
select pg_temp.as_user('f1435_owner', 'write');
insert into f1435_out (label, body) values ('set',
  public.mcp_set_loan_payment('f1435-set-1', pg_temp.id('loan'), '2026-06-01', 75000, ' Escrow analysis '));
select is(
  (select (body->'data') - 'id' - 'change_id' from f1435_out where label = 'set'),
  jsonb_build_object('loan_id', pg_temp.id('loan'), 'effective_date', '2026-06-01', 'escrow_minor', 75000,
    'note', 'Escrow analysis', 'previous_escrow_minor', null, 'undo_kind', 'loan_payment'),
  'MCP sets the escrow from the date, the note trimmed');
select is(public.mcp_set_loan_payment('f1435-set-1', pg_temp.id('loan'), '2026-06-01', 75000, 'Escrow analysis'),
  pg_temp.out('set'), 'the same key replays the answer');
select is(public.mcp_set_loan_payment('f1435-set-1', pg_temp.id('loan'), '2026-06-01', 76000, null)->'error'->>'code',
  'conflict', 'the same key with another escrow is a conflict');
reset role;

-- 3. The stored schedule: rows before the date keep everything; from it on only the escrow and payment move.
select is(pg_temp.row_on('loan', '2026-05-01'), pg_temp.out('before')->>'may', 'May, before the date, is as it was');
select is(pg_temp.row_on('loan', '2026-06-01'),
  replace(replace(pg_temp.out('before')->>'june', '/50000/', '/75000/'), '/169910', '/194910'),
  'June takes the new escrow; its interest and principal stay');
select is((select count(*)::integer from public.loan_schedule_rows s
  where s.loan_id = pg_temp.id('loan') and s.due_date >= '2026-06-01' and (s.escrow_minor, s.payment_minor - s.escrow_minor) <> (75000, s.interest_minor + s.principal_minor)),
  0, 'every later row carries 750.00 of escrow over its own principal and interest');
select is((select escrow_minor from public.loan_schedule_rows where loan_id = pg_temp.id('loan') and period = 360), 75000::bigint,
  'the last row too');
select is((select jsonb_agg(jsonb_build_array(s.part, s.amount_minor) order by s.part) from private.loan_parts s
  where s.transaction_id = pg_temp.id('may')), pg_temp.out('may_parts'), 'the attached May payment keeps its parts');

-- 4. The reads carry it.
select pg_temp.as_user('f1435_owner');
select is(
  (select (l->'escrow_changes'->0) - 'id' from jsonb_array_elements(public.mcp_list_loans()) l
   where l->>'id' = pg_temp.id('loan')::text),
  jsonb_build_object('effective_date', '2026-06-01', 'escrow_minor', 75000, 'note', 'Escrow analysis'),
  'mcp_list_loans lists the change');
select is(private.loan_escrow_ahead(pg_temp.id('loan'), 50000, '2026-05-15'), 75000::bigint,
  'the escrow ahead on 2026-05-15 is the next due date''s (2026-06-01): the new one');
select is(private.loan_escrow_ahead(pg_temp.id('loan'), 50000, '2026-04-15'), 50000::bigint,
  'on 2026-04-15 the next due date is before the change');
select is(
  (select (o->'next'->>'escrow_minor')::bigint || '/' || (o->'next'->>'amount_minor')::bigint
   from jsonb_array_elements(public.loan_outlooks('2026-05-15')) o where o->>'loan_id' = pg_temp.id('loan')::text),
  '75000/194910', 'the Loans list''s next payment carries the new escrow');
reset role;
do $jev$
begin
  perform set_config('request.jwt.claim.role', 'service_role', true);
  perform set_config('request.jwt.claims', '{"role":"service_role"}', true);
  insert into f1435_out (label, body) values ('cands', public.jev_loan_candidates(pg_temp.id('co')));
  perform set_config('request.jwt.claim.role', '', true);
  perform set_config('request.jwt.claims', '', true);
end
$jev$;
select is(
  (select c->'escrow_changes' from jsonb_array_elements(pg_temp.out('cands')) c
   where c->>'id' = pg_temp.id('loan')::text),
  jsonb_build_array(jsonb_build_object('effective_date', '2026-06-01', 'escrow_minor', 75000)),
  'Jev''s candidates carry it');

-- 5. Refusals.
select pg_temp.as_user('f1435_owner', 'write');
select is(public.mcp_set_loan_payment('f1435-early', pg_temp.id('loan'), '2025-12-01', 75000, null)->'error'->>'message',
  'payment change before the loan start', 'a date before the start is refused');
select is(public.mcp_set_loan_payment('f1435-demand', pg_temp.id('demand'), '2026-06-01', 1000, null)->'error'->>'message',
  'a demand loan has no escrow', 'a demand loan is refused');
select is(public.mcp_set_loan_payment('f1435-none', pg_temp.id('loan'), '2026-07-01', null, null)->'error'->>'message',
  'payment change not found', 'removing a change that is not there is refused');
select is(public.mcp_set_loan_payment('f1435-b', pg_temp.id('loan_b'), '2026-06-01', 75000, null)->'error'->>'message',
  'loan not found', 'another company''s loan is not found');
select is(public.mcp_set_loan_payment('f1435-bad', pg_temp.id('loan'), '2026-06-01', -1, null)->'error'->>'code',
  'validation', 'a negative escrow is validation');

-- 6. Undo puts it back; an undo after a later change is a conflict.
select is(public.mcp_undo('f1435-undo-1', 'loan_payment', (pg_temp.out('set')->'data'->>'id')::uuid)->>'ok', 'true',
  'undo takes the change back');
reset role;
select is(pg_temp.row_on('loan', '2026-06-01'), pg_temp.out('before')->>'june', 'and June is as it was');
select pg_temp.as_user('f1435_owner', 'write');
insert into f1435_out (label, body) values ('again',
  public.mcp_set_loan_payment('f1435-set-2', pg_temp.id('loan'), '2026-06-01', 75000, null));
select is(public.mcp_set_loan_payment('f1435-set-3', pg_temp.id('loan'), '2026-06-01', 80000, null)->'data'->'previous_escrow_minor',
  '75000'::jsonb, 'a second write on the date changes the change, and names the escrow before');
select is(public.mcp_undo('f1435-undo-2', 'loan_payment', (pg_temp.out('again')->'data'->>'id')::uuid)->'error'->>'code',
  'conflict', 'undoing the first once the second changed it is a conflict');
reset role;
select is(split_part(pg_temp.row_on('loan', '2026-06-01'), '/', 2), '80000', 'and the conflict changes nothing');

-- 7. The app's writes keep to the caller's company.
select pg_temp.as_user('f1435_owner');
insert into f1435 (label, id) values ('app', public.save_loan_payment_change(pg_temp.id('loan'), '2026-09-01', 90000, 'Letter'));
select is(public.save_loan_payment_change(pg_temp.id('loan'), '2026-10-01', 95000, null, pg_temp.id('app')), pg_temp.id('app'),
  'the app changes a change by its id');
select is(public.delete_loan_payment_change(pg_temp.id('app')), pg_temp.id('app'), 'and removes it');
insert into f1435 (label, id) values ('kept', public.save_loan_payment_change(pg_temp.id('loan'), '2026-11-01', 85000, null));
select pg_temp.as_user('f1435_other');
select throws_ok(format('select public.save_loan_payment_change(%L, ''2026-09-01'', 1000)', pg_temp.id('loan')),
  '42501', 'forbidden', 'another company''s loan is forbidden');
select throws_ok(format('select public.save_loan_payment_change(%L, ''2026-09-01'', 1000, null, %L)', pg_temp.id('loan_b'), pg_temp.id('kept')),
  '42501', 'forbidden', 'another company''s change, by its id, is forbidden even with B''s own loan');
select throws_ok(format('select public.delete_loan_payment_change(%L)', pg_temp.id('kept')),
  '42501', 'forbidden', 'and B cannot remove it');
reset role;
select is((select escrow_minor from public.loan_payment_changes where id = pg_temp.id('kept')), 85000::bigint,
  'A''s change is as A left it');

-- A viewer reads the company and cannot write a payment change (FLOW-1435, FLOW-876).
update public.companies set is_demo = true where id = pg_temp.id('co');
insert into public.company_viewers (user_id, company_id)
values (tests.get_supabase_uid('f1435_viewer'), pg_temp.id('co'));
select pg_temp.as_user('f1435_viewer');
select throws_ok(format('select public.save_loan_payment_change(%L, ''2026-12-01'', 1000)', pg_temp.id('loan')),
  '42501', 'forbidden', 'a viewer cannot add a payment change');
select throws_ok(format('select public.save_loan_payment_change(%L, ''2026-11-01'', 1000, null, %L)',
  pg_temp.id('loan'), pg_temp.id('kept')),
  '42501', 'forbidden', 'or change one by its id');
select throws_ok(format('select public.delete_loan_payment_change(%L)', pg_temp.id('kept')),
  '42501', 'forbidden', 'or remove one');
reset role;
select is((select escrow_minor from public.loan_payment_changes where id = pg_temp.id('kept')), 85000::bigint,
  'and the viewer''s refusals leave the change as it was');

-- 8. B's MCP token: A's write id is not found, A's loan is not found, B's own loan works.
select public.store_mcp_credential(tests.get_supabase_uid('f1435_other'), 'hash-f1435-write-0002',
  array['read','write'], now() + interval '90 days', 'pepper-1');
insert into f1435 (label, id) select 'write_b', id from private.mcp_credentials where token_hash = 'hash-f1435-write-0002';
select pg_temp.as_user('f1435_other', 'write_b');
select is(public.mcp_undo('f1435-b-undo', 'loan_payment', (pg_temp.out('set')->'data'->>'id')::uuid)->'error'->>'code',
  'not_found', 'B cannot undo A''s write');
select is(public.mcp_set_loan_payment('f1435-b-set', pg_temp.id('loan_b'), '2026-06-01', 70000, null)->'data'->>'escrow_minor',
  '70000', 'B sets its own loan''s escrow');
reset role;

-- 9. The loan keeps its changes valid.
select throws_ok(format('update public.loans set start_date = ''2026-12-01'' where id = %L', pg_temp.id('loan')),
  '23514', 'payment change before the loan start', 'the start does not move past a change');
select throws_ok(format('update public.loans set kind = ''demand'', term_months = null, payment_minor = null, escrow_minor = 0 where id = %L', pg_temp.id('loan')),
  '23514', 'a demand loan has no escrow', 'a loan with changes does not become a demand loan');

select * from finish();
rollback;
