-- FLOW-876: the app's save_loan_payment_change (a change by its id) and delete_loan_payment_change lock the loan before
-- the change, the order mcp_set_loan_payment and its undo take (0121), with two real sessions (dblink). Session b holds
-- the loan as an MCP write does; session a's app write waits for it before it takes the change, so b can still take
-- the change row: the two never wait on each other. The fixture is committed by session a and deleted at the end.
-- Fixed dates. @example.com only.

begin;

select plan(7);

create extension if not exists dblink with schema extensions;

-- As in loan_lock_order.test.sql: a superuser socket locally, a password on the CLI database.
create or replace function pg_temp.connect(p_name text)
returns text
language plpgsql
as $$
declare
  candidate text;
  errors text := '';
begin
  foreach candidate in array array[
    format('dbname=%s', current_database()),
    format('host=%s port=%s dbname=%s user=postgres password=postgres',
      host(inet_server_addr()), inet_server_port(), current_database()),
    format('host=127.0.0.1 port=5432 dbname=%s user=postgres password=postgres', current_database())
  ] loop
    begin
      perform extensions.dblink_connect(p_name, candidate);
      return 'connected';
    exception when others then
      errors := errors || ' | ' || sqlerrm;
    end;
  end loop;
  return 'no connection:' || errors;
end;
$$;

select is(pg_temp.connect('f876a'), 'connected', 'session a connects');
select is(pg_temp.connect('f876b'), 'connected', 'session b connects');

select extensions.dblink_exec('f876a', $setup$
  delete from public.companies where name = 'Example Escrow Lock Co';
  delete from auth.users where id = tests.get_supabase_uid('f876_lock');
  select tests.create_supabase_user('f876_lock', 'lock876@example.com');
  select tests.fixture_company('f876_lock', 'Example Escrow Lock Co');
  insert into public.loans (
    company_id, name, principal_minor, annual_rate_ppm, term_months, start_date, payment_minor, escrow_minor, currency
  )
  select id, 'Example Lock Bank', 20000000, 60000, 360, '2026-01-01', 169910, 50000, 'USD'
  from public.companies where name = 'Example Escrow Lock Co';
  insert into public.loan_payment_changes (company_id, loan_id, effective_date, escrow_minor)
  select l.company_id, l.id, v.day, 60000
  from public.loans l join public.companies c on c.id = l.company_id
  cross join (values ('2026-06-01'::date), ('2026-07-01'::date)) as v(day)
  where c.name = 'Example Escrow Lock Co';
$setup$);

select extensions.dblink_exec(s, $fn$
  create function pg_temp.try(p_sql text) returns text language plpgsql as $body$
  begin
    execute p_sql;
    return 'ok';
  exception when others then
    return sqlstate;
  end;
  $body$;
  grant execute on function pg_temp.try(text) to authenticated;
$fn$) from unnest(array['f876a', 'f876b']) s;

-- The loan's and each change's id, read once (session a is busy while it waits).
create temp table f876_ids (day date primary key, loan_id uuid, change_id uuid);
insert into f876_ids
select * from extensions.dblink('f876a', $q$
  select c.effective_date, l.id, c.id from public.loan_payment_changes c join public.loans l on l.id = c.loan_id
  join public.companies co on co.id = l.company_id
  where co.name = 'Example Escrow Lock Co'
$q$) as t(day date, loan_id uuid, change_id uuid);

-- Session b takes the loan, then (while a waits) the change row, without waiting.
create or replace function pg_temp.b_hold_loan()
returns void
language sql
as $$
  select extensions.dblink_exec('f876b', 'begin');
  select extensions.dblink_exec('f876b', $q$
    do $lock$
    begin
      perform 1 from public.loans l join public.companies c on c.id = l.company_id
      where c.name = 'Example Escrow Lock Co' for no key update of l;
    end
    $lock$
  $q$);
$$;

create or replace function pg_temp.b_take_change(p_day date)
returns text
language sql
as $$
  select r from extensions.dblink('f876b', format('select pg_temp.try(%L)', format(
    'select 1 from public.loan_payment_changes where id = %L for update nowait',
    (select i.change_id from f876_ids i where i.day = p_day)
  ))) as t(r text);
$$;

-- 3-5. The edit of a change by its id.
select pg_temp.b_hold_loan();
select extensions.dblink_exec('f876a', 'begin');
select extensions.dblink_exec('f876a', $q$do $as$ begin perform tests.authenticate_as('f876_lock'); end $as$$q$);
select extensions.dblink_send_query('f876a', format('select pg_temp.try(%L)', format(
  'select public.save_loan_payment_change(%L, ''2026-06-01'', 65000, null, %L)',
  (select loan_id from f876_ids where day = '2026-06-01'), (select change_id from f876_ids where day = '2026-06-01'))));
select pg_sleep(0.3);
select is(pg_temp.b_take_change('2026-06-01'), 'ok',
  'while the app''s edit waits for the loan, it holds no lock on the change');
select extensions.dblink_exec('f876b', 'rollback');
select is((select r from extensions.dblink_get_result('f876a') as t(r text)), 'ok',
  'the edit goes through once the loan is free');
select * from extensions.dblink_get_result('f876a') as t(r text);
select extensions.dblink_exec('f876a', 'rollback');

-- 6-7. The delete.
select pg_temp.b_hold_loan();
select extensions.dblink_exec('f876a', 'begin');
select extensions.dblink_exec('f876a', $q$do $as$ begin perform tests.authenticate_as('f876_lock'); end $as$$q$);
select extensions.dblink_send_query('f876a', format('select pg_temp.try(%L)', format(
  'select public.delete_loan_payment_change(%L)', (select change_id from f876_ids where day = '2026-07-01'))));
select pg_sleep(0.3);
select is(pg_temp.b_take_change('2026-07-01'), 'ok',
  'while the app''s delete waits for the loan, it holds no lock on the change');
select extensions.dblink_exec('f876b', 'rollback');
select is((select r from extensions.dblink_get_result('f876a') as t(r text)), 'ok',
  'the delete goes through once the loan is free');
select * from extensions.dblink_get_result('f876a') as t(r text);
select extensions.dblink_exec('f876a', 'rollback');

-- 7. Both changes are as they were: every write above rolled back.
select is(
  (select r from extensions.dblink('f876a', $q$
    select string_agg(c.effective_date || '=' || c.escrow_minor, ',' order by c.effective_date)
    from public.loan_payment_changes c join public.loans l on l.id = c.loan_id
    join public.companies co on co.id = l.company_id where co.name = 'Example Escrow Lock Co'
  $q$) as t(r text)),
  '2026-06-01=60000,2026-07-01=60000',
  'the fixture is as it was'
);

select extensions.dblink_exec('f876a', $cleanup$
  delete from public.companies where name = 'Example Escrow Lock Co';
  delete from auth.users where id = tests.get_supabase_uid('f876_lock');
$cleanup$);
select extensions.dblink_disconnect('f876a');
select extensions.dblink_disconnect('f876b');

select * from finish();

rollback;
