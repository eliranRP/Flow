-- FLOW-876 (20261205120034_flow_876_loan_payment_hardening.sql): the undo of a set_loan_payment write waits for the
-- later writes on its loan and date; mcp_set_loan_payment checks the principal and interest the tool read under the
-- loan's lock; Jev's loan fill checks the escrow part against the stored schedule; a loan takes at most 120 changes.
-- The lock order of the app's writes is in flow_876_loan_payment_lock.test.sql. Invented names and figures,
-- @example.com only.

begin;

select plan(21);

select tests.create_supabase_user('f876_owner', 'f876-owner@example.com');

create temp table f876 (label text primary key, id uuid);
grant all on f876 to authenticated, service_role;
create temp table f876_out (label text primary key, body jsonb);
grant all on f876_out to authenticated, service_role;

create or replace function pg_temp.id(p_label text)
returns uuid language sql set search_path = '' as $$ select id from pg_temp.f876 where label = p_label; $$;

create or replace function pg_temp.out(p_label text)
returns jsonb language sql set search_path = '' as $$ select body from pg_temp.f876_out where label = p_label; $$;

create or replace function pg_temp.escrow_on(p_date date)
returns bigint language sql set search_path = '' as $$
  select c.escrow_minor from public.loan_payment_changes c where c.loan_id = pg_temp.id('loan') and c.effective_date = p_date;
$$;

create or replace function pg_temp.as_owner()
returns void
language plpgsql
as $$
declare
  uid uuid := tests.get_supabase_uid('f876_owner');
begin
  perform set_config('role', 'authenticated', true);
  perform set_config('request.jwt.claim.sub', uid::text, true);
  perform set_config('request.jwt.claim.role', 'authenticated', true);
  perform set_config('request.jwt.claims', jsonb_build_object('sub', uid, 'role', 'authenticated', 'aal', 'aal1',
    'mcp_tid', pg_temp.id('write'))::text, true);
end;
$$;
grant execute on all functions in schema pg_temp to authenticated, service_role;

insert into f876 (label, id) values ('co', tests.fixture_company('f876_owner', 'Example Escrow Hardening Co'));

-- 200,000.00 at 6% over 360 months from 2026-01-01: principal and interest 1,199.10, escrow 500.00.
with made as (
  insert into public.loans (company_id, name, principal_minor, annual_rate_ppm, term_months, start_date, payment_minor,
    escrow_minor, currency)
  values (pg_temp.id('co'), 'Example Bank mortgage', 20000000, 60000, 360, '2026-01-01', 169910, 50000, 'USD')
  returning id
)
insert into f876 (label, id) select 'loan', id from made;

select public.store_mcp_credential(tests.get_supabase_uid('f876_owner'), 'hash-f876-write-0001',
  array['read','write'], now() + interval '90 days', 'pepper-1');
insert into f876 (label, id) select 'write', id from private.mcp_credentials where token_hash = 'hash-f876-write-0001';

-- 1. Undo order: 600.00, then 700.00, then 600.00 again on one date.
select pg_temp.as_owner();
insert into f876_out (label, body) values
  ('w1', public.mcp_set_loan_payment('f876-w1', pg_temp.id('loan'), '2026-06-01', 60000)),
  ('w2', public.mcp_set_loan_payment('f876-w2', pg_temp.id('loan'), '2026-06-01', 70000)),
  ('w3', public.mcp_set_loan_payment('f876-w3', pg_temp.id('loan'), '2026-06-01', 60000));
select is(public.mcp_undo('f876-u1', 'loan_payment', (pg_temp.out('w1')->'data'->>'id')::uuid)->'error'->>'code',
  'conflict', 'the first write is not undone while two later ones on its date stand');
select is(pg_temp.escrow_on('2026-06-01'), 60000::bigint, 'and the third write''s escrow stays');
select is(public.mcp_undo('f876-u2', 'loan_payment', (pg_temp.out('w2')->'data'->>'id')::uuid)->'error'->>'code',
  'conflict', 'nor the second while the third stands');
select is(public.mcp_undo('f876-u3', 'loan_payment', (pg_temp.out('w3')->'data'->>'id')::uuid)->>'ok', 'true',
  'the newest write undoes');
select is(pg_temp.escrow_on('2026-06-01'), 70000::bigint, 'back to the second write''s escrow');
select is(public.mcp_undo('f876-u2b', 'loan_payment', (pg_temp.out('w2')->'data'->>'id')::uuid)->>'ok', 'true',
  'then the second');
select is(public.mcp_undo('f876-u1b', 'loan_payment', (pg_temp.out('w1')->'data'->>'id')::uuid)->>'ok', 'true',
  'then the first');
select is(pg_temp.escrow_on('2026-06-01'), null::bigint, 'and the date has no change again');

-- 2. The principal and interest the tool read: 1,199.10 for the first row on or after 2026-07-01.
select is(public.mcp_set_loan_payment('f876-pi', pg_temp.id('loan'), '2026-07-01', 80000, null, 119000)->'error'->>'code',
  'conflict', 'a payment read against other principal and interest is a conflict');
select is(pg_temp.escrow_on('2026-07-01'), null::bigint, 'and writes nothing');
select is(public.mcp_set_loan_payment('f876-pi', pg_temp.id('loan'), '2026-07-01', 80000, null, 119910)->>'ok', 'true',
  'the same key with the stored principal and interest writes (the conflict was not stored)');
select is(pg_temp.escrow_on('2026-07-01'), 80000::bigint, 'the escrow from 2026-07-01 on is 800.00');
select is(public.mcp_set_loan_payment('f876-pi-rm', pg_temp.id('loan'), '2026-07-01', null, null, 119910)->'error'->>'code',
  'validation', 'principal and interest with no escrow is refused');
reset role;

-- 3. Jev's fill of an August payment: the escrow due then is 800.00 now.
insert into f876 (label, id)
values ('aug', tests.fixture_line(pg_temp.id('co'), 'f876:aug', 199910, 'expense', null, null, '2026-08-01', 'USD',
  p_suggested => true));
insert into public.review_queue (company_id, transaction_id, status, reason)
select pg_temp.id('co'), pg_temp.id('aug'), 'open', 'suggested'
where not exists (select 1 from public.review_queue q where q.transaction_id = pg_temp.id('aug'));
update public.review_queue set status = 'open', resolved_at = null where transaction_id = pg_temp.id('aug');

create or replace function pg_temp.parts(p_escrow bigint)
returns jsonb language sql set search_path = '' as $$
  select jsonb_build_array(
    jsonb_build_object('part', 'interest', 'amount_minor', s.interest_minor, 'scheduled_minor', s.interest_minor),
    jsonb_build_object('part', 'escrow', 'amount_minor', p_escrow, 'scheduled_minor', p_escrow),
    jsonb_build_object('part', 'principal', 'amount_minor', 199910 - s.interest_minor - p_escrow,
      'scheduled_minor', s.principal_minor))
  from public.loan_schedule_rows s where s.loan_id = pg_temp.id('loan') and s.due_date = '2026-08-01';
$$;
grant execute on function pg_temp.parts(bigint) to service_role;

do $call$
begin
  perform set_config('request.jwt.claim.role', 'service_role', true);
  perform set_config('request.jwt.claims', '{"role":"service_role"}', true);
  insert into f876_out values ('jev_stale', public.jev_prefill_loan(
    pg_temp.id('co'), pg_temp.id('aug'), pg_temp.id('loan'), pg_temp.parts(50000), 'jev-1.13.0', 0.99));
  insert into f876_out values ('jev_due', public.jev_prefill_loan(
    pg_temp.id('co'), pg_temp.id('aug'), pg_temp.id('loan'), pg_temp.parts(80000), 'jev-1.13.0', 0.99));
end
$call$;
select is(pg_temp.out('jev_stale') - 'reason', '{"loan": false, "skipped": "refused"}'::jsonb,
  'Jev''s parts with the escrow before the change are not written');
select is((select count(*)::integer from private.loan_parts s where s.transaction_id = pg_temp.id('aug')), 3,
  'the parts with the escrow due are');
select is(pg_temp.out('jev_due')->>'loan', 'true', 'and Jev says so');

-- 4. At most 120 changes a loan: 119 more monthly ones beside the one from 2026-07-01.
insert into public.loan_payment_changes (company_id, loan_id, effective_date, escrow_minor)
select pg_temp.id('co'), pg_temp.id('loan'), ('2026-09-01'::date + make_interval(months => n))::date, 80000
from generate_series(0, 118) n;
select is((select count(*)::integer from public.loan_payment_changes where loan_id = pg_temp.id('loan')), 120,
  'a loan takes 120 changes');
select pg_temp.as_owner();
select throws_ok(format('select public.save_loan_payment_change(%L, ''2040-01-01'', 1000)', pg_temp.id('loan')),
  '23514', 'too many payment changes', 'the app''s 121st is refused');
select is(public.save_loan_payment_change(pg_temp.id('loan'), '2026-07-01', 81000), (
  select c.id from public.loan_payment_changes c where c.loan_id = pg_temp.id('loan') and c.effective_date = '2026-07-01'),
  'a change on a date that has one still replaces it');
select is(public.mcp_set_loan_payment('f876-cap', pg_temp.id('loan'), '2040-01-01', 1000)->'error'->>'message',
  'too many payment changes', 'and MCP''s 121st is refused by name');
select public.delete_loan_payment_change((select c.id from public.loan_payment_changes c
  where c.loan_id = pg_temp.id('loan') and c.effective_date = '2026-09-01'));
select is(public.mcp_set_loan_payment('f876-cap', pg_temp.id('loan'), '2040-01-01', 1000)->>'ok', 'true',
  'the same key writes once a change is removed: the refusal was not stored');
reset role;

select * from finish();

rollback;
