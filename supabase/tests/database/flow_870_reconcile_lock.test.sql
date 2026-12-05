-- FLOW-870: with two real sessions (dblink). The reconciliation writes of one bank account wait for each other
-- (private.reconcile_lock): while session b holds the account, session a's reopen and start answer unavailable, and
-- go through once b is done. A loan review confirm holds the loan's lines: while session b holds one of them, the
-- confirm waits (and gives up after 5 s, its own lock timeout), and goes through once b is done. The fixture is committed by
-- session a and deleted at the end. Invented data, @example.com only.

begin;

select plan(9);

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

select is(pg_temp.connect('f870a'), 'connected', 'session a connects');
select is(pg_temp.connect('f870b'), 'connected', 'session b connects');

-- A company with a finished March statement on acct-1, and a loan with a flagged payment and a payment that is not.
select extensions.dblink_exec('f870a', $setup$
  delete from public.companies where name = 'Example Reconcile Lock Co';
  delete from auth.users where id = tests.get_supabase_uid('f870_lock');
  select tests.create_supabase_user('f870_lock', 'lock870@example.com');
  do $fx$
  declare
    co uuid := tests.fixture_company('f870_lock', 'Example Reconcile Lock Co');
    loan uuid;
    line uuid;
    k text;
  begin
    insert into public.transactions (
      company_id, direction, doc_kind, line_status, amount_gross, amount_net, amount_original, vat_amount,
      vat_status, doc_date, cash_date, currency, source, external_id, idempotency_key, description, provider_meta
    ) values
      (co, 'income', 'receipt', 'posted', 300000, 300000, 300000, 0, 'unknown', '2026-03-05', '2026-03-05', 'USD',
       'mercury', 'f870l-rent', 'f870l:rent', 'Example rent', '{"account_id": "acct-1"}'),
      (co, 'expense', 'receipt', 'posted', -20000, -20000, 20000, 0, 'unknown', '2026-04-02', '2026-04-02', 'USD',
       'mercury', 'f870l-april', 'f870l:april', 'Example April', '{"account_id": "acct-1"}');
    insert into public.bank_reconciliations (company_id, bank_account_id, currency, statement_date,
      opening_balance_minor, ending_balance_minor, status, finished_at)
    values (co, 'acct-1', 'USD', '2026-03-31', 0, 300000, 'finished', now());
    insert into public.bank_reconciliation_lines (company_id, reconciliation_id, transaction_id, amount_minor, cash_date)
    select co, r.id, t.id, t.amount_gross, t.cash_date
    from public.bank_reconciliations r, public.transactions t
    where r.company_id = co and t.company_id = co and t.idempotency_key = 'f870l:rent';
    perform public.store_mcp_credential(tests.get_supabase_uid('f870_lock'), 'hash-f870l-write', array['read','write'],
      now() + interval '90 days', 'pepper-1');
    insert into public.loans (company_id, name, principal_minor, annual_rate_ppm, term_months,
      start_date, payment_minor, escrow_minor, currency)
    values (co, 'Example Bank mortgage', 10000000, 60000, 360, current_date - 400, 100000, 10000, 'USD')
    returning id into loan;
    foreach k in array array['flagged', 'fine'] loop
      line := tests.fixture_line(co, 'f870l:' || k, 100000, 'expense', null, null,
        current_date - (case k when 'flagged' then 40 else 70 end), 'USD');
      perform tests.loan_split(line, loan, (
        select jsonb_agg(jsonb_build_object('part', v.part, 'amount_minor', v.amount, 'scheduled_minor', v.amount,
          'needs_review', false,
          'category_id', (select c.id from public.categories c where c.company_id = co
            and c.loan_part::text = v.part order by c.sort_order limit 1)))
        from (values ('interest', 50000::bigint), ('escrow', 10000::bigint), ('principal', 40000::bigint)) as v(part, amount)));
      if k = 'flagged' then
        perform tests.loan_split_review(line, true);
      end if;
    end loop;
  end
  $fx$;
$setup$);

create or replace function pg_temp.val(p_sql text)
returns text
language sql
as $$ select r from extensions.dblink('f870a', p_sql) as t(r text); $$;

create temp table f870l as
select
  pg_temp.val($q$select id::text from public.companies where name = 'Example Reconcile Lock Co'$q$)::uuid as co,
  pg_temp.val($q$select r.id::text from public.bank_reconciliations r join public.companies c on c.id = r.company_id
    where c.name = 'Example Reconcile Lock Co'$q$)::uuid as rec,
  pg_temp.val($q$select l.id::text from public.loans l join public.companies c on c.id = l.company_id
    where c.name = 'Example Reconcile Lock Co'$q$)::uuid as loan,
  pg_temp.val($q$select t.id::text from public.transactions t where t.idempotency_key = 'f870l:fine'$q$)::uuid as fine,
  pg_temp.val($q$select id::text from private.mcp_credentials where token_hash = 'hash-f870l-write'$q$)::uuid as token,
  pg_temp.val($q$select tests.get_supabase_uid('f870_lock')::text$q$)::uuid as uid;

-- Session a acts as the owner through the MCP token, with production's 8 s statement timeout and no lock timeout of its
-- own: the functions' own 5 s lock timeout ends a wait first (unavailable, not a refusal).
create or replace function pg_temp.as_owner()
returns text
language sql
as $$
  select format($c$
    set statement_timeout = '8s';
    set lock_timeout = 0;
    set role authenticated;
    set request.jwt.claim.sub = %L;
    set request.jwt.claim.role = 'authenticated';
    set request.jwt.claims = %L;
  $c$, f.uid, json_build_object('sub', f.uid, 'role', 'authenticated', 'aal', 'aal1', 'mcp_tid', f.token))
  from f870l f;
$$;

create or replace function pg_temp.mcp(p_call text)
returns jsonb
language plpgsql
as $$
declare
  result jsonb;
begin
  perform extensions.dblink_exec('f870a', 'begin');
  perform extensions.dblink_exec('f870a', pg_temp.as_owner());
  select r into result from extensions.dblink('f870a', p_call) as t(r jsonb);
  perform extensions.dblink_exec('f870a', 'commit');
  perform extensions.dblink_exec('f870a', 'reset role');
  return result;
end;
$$;

-- 3-4. Session b holds acct-1: a's reopen of March and start of April answer unavailable.
select extensions.dblink_exec('f870b', 'begin');
select * from extensions.dblink('f870b', format('select private.reconcile_lock(%L::uuid, %L)::text', (select co from f870l), 'acct-1'))
  as t(r text);
select is(pg_temp.mcp(format('select public.mcp_set_reconciliation(%L, %L::uuid, %L, %L)', 'f870l-r1', (select rec from f870l),
  'reopen', 'Example late fee')) -> 'error' ->> 'code', 'unavailable', 'a reopen waits for the account''s other write');
select is(pg_temp.mcp(format('select public.mcp_start_reconciliation(%L, %L, %L::date, %s)', 'f870l-s1', 'acct-1', '2026-04-30', 280000))
  -> 'error' ->> 'code', 'unavailable', 'so does a start');

-- 5. Once b is done, the reopen goes through.
select extensions.dblink_exec('f870b', 'rollback');
select is(pg_temp.mcp(format('select public.mcp_set_reconciliation(%L, %L::uuid, %L, %L)', 'f870l-r2', (select rec from f870l),
  'reopen', 'Example late fee')) -> 'data' ->> 'status', 'open', 'and goes through once it is done');

-- 6-7. Session b holds a payment of the loan that is not flagged: a's confirm waits for it and gives up.
select extensions.dblink_exec('f870b', 'begin');
select extensions.dblink_exec('f870b', format('do $h$ begin perform 1 from public.transactions where id = %L for update; end $h$', (select fine from f870l)));
select extensions.dblink_exec('f870a', 'begin');
select extensions.dblink_exec('f870a', pg_temp.as_owner());
select is(extensions.dblink_exec('f870a', format('do $h$ begin perform public.confirm_loan_split_review(%L::uuid); end $h$', (select loan from f870l)), false),
  'ERROR', 'a confirm waits for the loan''s lines');
select is(extensions.dblink_error_message('f870a') ~ 'lock timeout', true, 'and gives up at its lock timeout');
select extensions.dblink_exec('f870a', 'rollback');
select extensions.dblink_exec('f870a', 'reset role');
select extensions.dblink_exec('f870b', 'rollback');

-- 8. Once b is done, the confirm clears the flagged payment.
select extensions.dblink_exec('f870a', 'begin');
select extensions.dblink_exec('f870a', pg_temp.as_owner());
select is((select r from extensions.dblink('f870a', format('select public.confirm_loan_split_review(%L::uuid) ->> ''confirmed''',
  (select loan from f870l))) as t(r text)), '1', 'and clears the flagged payment once b is done');
select extensions.dblink_exec('f870a', 'commit');
select extensions.dblink_exec('f870a', 'reset role');

-- The company goes with its statement, its loan and its lines.
select extensions.dblink_exec('f870a', $cleanup$
  delete from public.companies where name = 'Example Reconcile Lock Co';
  delete from auth.users where id = tests.get_supabase_uid('f870_lock');
$cleanup$);
select is(pg_temp.val($q$select count(*)::text from public.companies where name = 'Example Reconcile Lock Co'$q$), '0',
  'the fixture is gone');
select extensions.dblink_disconnect('f870a');
select extensions.dblink_disconnect('f870b');

select * from finish();

rollback;
