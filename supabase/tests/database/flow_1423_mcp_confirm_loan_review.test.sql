-- FLOW-1423: the MCP's confirm_loan_review (mcp_confirm_loan_split_review, 20261204153656). It clears what the
-- app's confirm clears, replays a key, refuses another company's loan, and keeps an undo (kind loan_review) that
-- flags the cleared lines again; an undo once a line is flagged again or gone is a conflict and changes nothing.
-- Invented names and figures, @example.com only. Dates follow current_date.

begin;

select plan(19);

do $users$
begin
  perform tests.create_supabase_user('f1423m_owner', 'f1423m-owner@example.com');
  perform tests.create_supabase_user('f1423m_other', 'f1423m-other@example.com');
end
$users$;

create temp table f1423m (label text primary key, id uuid);
grant all on f1423m to authenticated, service_role;
create temp table f1423m_out (label text primary key, body jsonb);
grant all on f1423m_out to authenticated, service_role;

create or replace function pg_temp.id(p_label text)
returns uuid language sql set search_path = '' as $$ select id from pg_temp.f1423m where label = p_label; $$;

create or replace function pg_temp.out(p_label text)
returns jsonb language sql set search_path = '' as $$ select body from pg_temp.f1423m_out where label = p_label; $$;

create or replace function pg_temp.m1(k integer)
returns date language sql set search_path = '' as $$
  select (date_trunc('month', current_date) + make_interval(months => k))::date;
$$;

create or replace function pg_temp.flagged(p_label text)
returns integer language sql set search_path = '' as $$
  select count(*)::integer from private.loan_parts s where s.transaction_id = pg_temp.id(p_label) and s.needs_review;
$$;

-- A line on the loan, split into three parts adding up to it (p_off over, stored flagged), then flagged.
create or replace function pg_temp.loan_line(p_co text, p_label text, p_loan text, p_date date, p_off bigint default 0)
returns void language plpgsql set search_path = '' as $$
declare
  line uuid;
begin
  line := tests.fixture_line(pg_temp.id(p_co), 'f1423m:' || p_label, 100000, 'expense', null, null, p_date, 'USD');
  insert into pg_temp.f1423m (label, id) values (p_label, line);
  perform tests.loan_split(line, pg_temp.id(p_loan), (
    select jsonb_agg(jsonb_build_object('part', v.part, 'amount_minor', v.amount, 'scheduled_minor', v.amount,
      'needs_review', p_off <> 0,
      'category_id', (select c.id from public.categories c where c.company_id = pg_temp.id(p_co)
        and c.loan_part::text = v.part order by c.sort_order limit 1)))
    from (values ('interest', 50000::bigint), ('escrow', 10000::bigint), ('principal', 40000 + p_off)) as v(part, amount)
  ));
  if p_off = 0 then
    perform tests.loan_split_review(line, true);
  end if;
end; $$;

create or replace function pg_temp.new_loan(p_co text, p_label text, p_name text)
returns void language plpgsql set search_path = '' as $$
declare
  loan uuid;
begin
  insert into public.loans (company_id, name, principal_minor, annual_rate_ppm, term_months,
    start_date, payment_minor, escrow_minor, currency)
  values (pg_temp.id(p_co), p_name, 10000000, 60000, 360, pg_temp.m1(-12), 100000, 10000, 'USD')
  returning id into loan;
  insert into pg_temp.f1423m (label, id) values (p_label, loan);
end; $$;

create or replace function pg_temp.as_mcp(p_label text)
returns void
language plpgsql
as $$
declare
  uid uuid := tests.get_supabase_uid('f1423m_owner');
begin
  perform set_config('role', 'authenticated', true);
  perform set_config('request.jwt.claim.sub', uid::text, true);
  perform set_config('request.jwt.claim.role', 'authenticated', true);
  perform set_config('request.jwt.claims', json_build_object(
    'sub', uid, 'role', 'authenticated', 'aal', 'aal1', 'mcp_tid', pg_temp.id(p_label))::text, true);
end;
$$;
grant execute on all functions in schema pg_temp to authenticated, service_role;

insert into f1423m (label, id) values
  ('co', tests.fixture_company('f1423m_owner', 'Example MCP Loan Co')),
  ('co_b', tests.fixture_company('f1423m_other', 'Example Other MCP Co'));

-- A's loan: good is flagged with parts that add up; bad's parts are 5.00 over the line. B has a loan of its own.
select pg_temp.new_loan('co', 'loan', 'Example Bank mortgage');
select pg_temp.loan_line('co', 'good', 'loan', pg_temp.m1(-2) + 1);
select pg_temp.loan_line('co', 'bad', 'loan', pg_temp.m1(-1) + 1, 500);
select pg_temp.new_loan('co_b', 'loan_b', 'Example Other mortgage');
select pg_temp.loan_line('co_b', 'b_line', 'loan_b', pg_temp.m1(-2) + 1);

select public.store_mcp_credential(tests.get_supabase_uid('f1423m_owner'), 'hash-f1423-write-0001',
  array['read','write'], now() + interval '90 days', 'pepper-1');
select public.store_mcp_credential(tests.get_supabase_uid('f1423m_owner'), 'hash-f1423-read-0001',
  array['read'], now() + interval '90 days', 'pepper-1');
insert into f1423m (label, id) select 'write', id from private.mcp_credentials where token_hash = 'hash-f1423-write-0001';
insert into f1423m (label, id) select 'read', id from private.mcp_credentials where token_hash = 'hash-f1423-read-0001';

-- 1. Who may call it.
select ok(has_function_privilege('authenticated', 'public.mcp_confirm_loan_split_review(text,uuid)', 'execute'),
  'flow-mcp (authenticated, with the caller''s token) may call it');
select ok(not has_function_privilege('anon', 'public.mcp_confirm_loan_split_review(text,uuid)', 'execute')
  and not has_function_privilege('service_role', 'public.mcp_confirm_loan_split_review(text,uuid)', 'execute'),
  'anon and the service role may not');

select pg_temp.as_mcp('read');
select is(public.mcp_confirm_loan_split_review('f1423-read-1', pg_temp.id('loan'))->>'ok', 'false',
  'a read-only token is refused');
reset role;
select is(pg_temp.flagged('good'), 3, 'and the flag stays');

-- 2. The write, its replay, and its refusals.
select pg_temp.as_mcp('write');
insert into f1423m_out (label, body) values
  ('confirm', public.mcp_confirm_loan_split_review('f1423-confirm-1', pg_temp.id('loan')));
select is(
  (select (body->'data') - 'id' from f1423m_out where label = 'confirm'),
  jsonb_build_object('loan_id', pg_temp.id('loan'), 'confirmed', 1, 'left', 1,
    'transaction_ids', jsonb_build_array(pg_temp.id('good')), 'undo_kind', 'loan_review'),
  'MCP confirms the line whose parts add up, leaves the other, and answers with its undo kind'
);
select ok((select body->'data'->>'id' from f1423m_out where label = 'confirm') is not null, 'and the write''s id');
select is(public.mcp_confirm_loan_split_review('f1423-confirm-1', pg_temp.id('loan')), pg_temp.out('confirm'),
  'the same key replays the answer');
select is(public.mcp_confirm_loan_split_review('f1423-confirm-1', pg_temp.id('loan_b'))->'error'->>'code', 'conflict',
  'the same key for another loan is a conflict');
select is(public.mcp_confirm_loan_split_review('f1423-confirm-2', pg_temp.id('loan_b'))->'error'->>'code', 'not_found',
  'another company''s loan is not found');
select is(public.mcp_confirm_loan_split_review('f1423-confirm-3', pg_temp.id('loan'))->'data',
  jsonb_build_object('loan_id', pg_temp.id('loan'), 'confirmed', 0, 'left', 1, 'transaction_ids', '[]'::jsonb,
    'undo_kind', null, 'id', null),
  'nothing more to clear answers confirmed 0 and keeps no undo');
reset role;
select is(pg_temp.flagged('good') || '/' || pg_temp.flagged('bad') || '/' || pg_temp.flagged('b_line'), '0/3/3',
  'only the line that adds up was cleared, and B''s loan is untouched');

-- 3. Undo flags the cleared line again; a second undo finds nothing.
select pg_temp.as_mcp('write');
select is(
  public.mcp_undo('f1423-undo-1', 'loan_review', (pg_temp.out('confirm')->'data'->>'id')::uuid)->>'ok', 'true',
  'undo takes the confirm back');
select is(
  public.mcp_undo('f1423-undo-2', 'loan_review', (pg_temp.out('confirm')->'data'->>'id')::uuid)->'error'->>'code',
  'not_found', 'a second undo finds nothing to undo');
reset role;
select is(pg_temp.flagged('good'), 3, 'and the line waits for review again');
select is((select b.flagged_parts from public.loan_balances b where b.loan_id = pg_temp.id('loan')), 6,
  'the loans list counts both lines again');

-- 4. Undo conflicts: the line flagged again since, or gone since.
select pg_temp.as_mcp('write');
insert into f1423m_out (label, body) values
  ('again', public.mcp_confirm_loan_split_review('f1423-confirm-4', pg_temp.id('loan')));
reset role;
select tests.loan_split_review(pg_temp.id('good'), true);
select pg_temp.as_mcp('write');
select is(
  public.mcp_undo('f1423-undo-3', 'loan_review', (pg_temp.out('again')->'data'->>'id')::uuid)->'error'->>'code',
  'conflict', 'an undo once the line is flagged again is a conflict');

insert into f1423m_out (label, body) values
  ('third', public.mcp_confirm_loan_split_review('f1423-confirm-5', pg_temp.id('loan')));
reset role;
update public.transactions set removed_at = now() where id = pg_temp.id('good');
select pg_temp.as_mcp('write');
select is(
  public.mcp_undo('f1423-undo-4', 'loan_review', (pg_temp.out('third')->'data'->>'id')::uuid)->'error'->>'code',
  'conflict', 'an undo once the line is gone is a conflict');
reset role;
select is(pg_temp.flagged('good'), 0, 'and the conflict changes nothing');
select is(
  (select count(*)::integer from private.mcp_writes w
   where w.id in ((pg_temp.out('again')->'data'->>'id')::uuid, (pg_temp.out('third')->'data'->>'id')::uuid)
     and w.undone_at is null),
  2, 'both conflicting writes stay open');

select * from finish();
rollback;
