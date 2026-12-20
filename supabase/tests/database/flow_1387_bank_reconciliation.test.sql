-- FLOW-1387 (decision 0276): bank reconciliation. A statement clears a bank account's lines, finishes
-- only when it balances, locks the cleared lines' money (not their coding), shows a sync's later
-- change, reopens with a reason, and undoes. @example.com only.

begin;

select plan(45);

select tests.create_supabase_user('f1387_owner', 'owner1387@example.com');
select tests.create_supabase_user('f1387_other', 'other1387@example.com');

create temp table f1387 (label text primary key, id uuid);
grant all on f1387 to authenticated, service_role;
create temp table r1387 (label text primary key, r jsonb);
grant all on r1387 to authenticated, service_role;
create or replace function pg_temp.id(p_label text)
returns uuid language sql set search_path = '' as $$ select id from pg_temp.f1387 where label = p_label; $$;
grant execute on function pg_temp.id(text) to authenticated, service_role;

create or replace function pg_temp.mcp(p_sql text)
returns jsonb
language plpgsql
set search_path = ''
as $$
declare
  uid uuid := tests.get_supabase_uid('f1387_owner');
  result jsonb;
begin
  perform set_config('role', 'authenticated', true);
  perform set_config('request.jwt.claim.sub', uid::text, true);
  perform set_config('request.jwt.claim.role', 'authenticated', true);
  perform set_config('request.jwt.claims',
    json_build_object('sub', uid, 'role', 'authenticated', 'aal', 'aal1', 'mcp_tid', pg_temp.id('write'))::text, true);
  execute p_sql into result;
  reset role;
  perform set_config('request.jwt.claims', '', true);
  perform set_config('request.jwt.claim.sub', '', true);
  return result;
end;
$$;
grant execute on function pg_temp.mcp(text) to authenticated, service_role;

-- The same call as another user with their own write token (FLOW-1390: a viewer's write).
create or replace function pg_temp.mcp_as(p_user text, p_sql text, p_token text default 'viewer')
returns jsonb
language plpgsql
set search_path = ''
as $$
declare
  uid uuid := tests.get_supabase_uid(p_user);
  result jsonb;
begin
  perform set_config('role', 'authenticated', true);
  perform set_config('request.jwt.claim.sub', uid::text, true);
  perform set_config('request.jwt.claim.role', 'authenticated', true);
  perform set_config('request.jwt.claims',
    json_build_object('sub', uid, 'role', 'authenticated', 'aal', 'aal1', 'mcp_tid', pg_temp.id(p_token))::text, true);
  execute p_sql into result;
  reset role;
  perform set_config('request.jwt.claims', '', true);
  perform set_config('request.jwt.claim.sub', '', true);
  return result;
end;
$$;
grant execute on function pg_temp.mcp_as(text, text, text) to authenticated, service_role;

select tests.authenticate_as('f1387_owner');
select public.create_company('Example Reconcile Co', true);
reset role;
insert into f1387 (label, id) select 'company', id from public.companies where name = 'Example Reconcile Co';
select public.store_mcp_credential(
  tests.get_supabase_uid('f1387_owner'), 'hash-f1387-write-1', array['read','write'], now() + interval '90 days', 'pepper-1'
);
insert into f1387 (label, id) select 'write', id from private.mcp_credentials where token_hash = 'hash-f1387-write-1';

-- Four bank lines on account acct-1 (two in March, one in April, one on another account).
insert into public.transactions (
  company_id, direction, doc_kind, line_status, amount_gross, amount_net, amount_original, vat_amount,
  vat_status, doc_date, cash_date, currency, source, external_id, idempotency_key, description, provider_meta
)
select pg_temp.id('company'), v.dir::public.txn_direction, 'receipt', 'posted', v.amt, v.amt, abs(v.amt), 0, 'unknown',
  v.d, v.d, 'USD', 'mercury', v.k, 'f1387:' || v.k, v.descr, jsonb_build_object('account_id', v.acct)
from (values
  ('income', 300000::bigint, date '2026-03-05', 'm-rent', 'Example rent', 'acct-1'),
  ('expense', -50000::bigint, date '2026-03-20', 'm-fee', 'Example fee', 'acct-1'),
  ('expense', -20000::bigint, date '2026-04-02', 'm-april', 'Example April', 'acct-1'),
  ('expense', -10000::bigint, date '2026-03-10', 'm-other', 'Example other account', 'acct-2')
) v(dir, amt, d, k, descr, acct);
insert into f1387 (label, id) select replace(idempotency_key, 'f1387:', ''), id from public.transactions where idempotency_key like 'f1387:%';

-- 1-6. Start: the March lines of the account clear; the statement balances.
select is(
  pg_temp.mcp('select public.mcp_start_reconciliation(''f1387-s1'', ''acct-1'', ''2026-03-31'', 350000)') -> 'error' ->> 'message',
  'the first reconciliation needs opening_balance_minor',
  'the first statement needs its opening balance'
);
insert into r1387 values ('s1', pg_temp.mcp('select public.mcp_start_reconciliation(''f1387-s2'', ''acct-1'', ''2026-03-31'', 350000, 100000)'));
select is((select r ->> 'ok' from r1387 where label = 's1'), 'true', 'the March statement starts');
insert into f1387 (label, id) select 'rec1', (r -> 'data' ->> 'reconciliation_id')::uuid from r1387 where label = 's1';
select is(
  pg_temp.mcp('select public.mcp_start_reconciliation(''f1387-s2'', ''acct-1'', ''2026-03-31'', 350000, 100000)') -> 'data' ->> 'reconciliation_id',
  (select r -> 'data' ->> 'reconciliation_id' from r1387 where label = 's1'),
  'the same idempotency key and arguments replay the start (FLOW-1390)'
);
select is(
  (select (r -> 'data' ->> 'cleared_count')::integer || ':' || (r -> 'data' ->> 'cleared_minor') || ':' || (r -> 'data' ->> 'difference_minor')
   from r1387 where label = 's1'),
  '2:250000:0',
  'the two March lines of the account clear (not April''s, not the other account''s), and it balances'
);
select is(
  pg_temp.mcp('select public.mcp_start_reconciliation(''f1387-s3'', ''acct-1'', ''2026-04-30'', 330000)') -> 'error' ->> 'message',
  'a reconciliation of this account is open',
  'one open statement per account'
);
select is(
  pg_temp.mcp('select public.mcp_start_reconciliation(''f1387-s4'', ''acct-9'', ''2026-03-31'', 0, 0)') -> 'error' ->> 'message',
  'bank account not found',
  'an unknown account is refused'
);
select is(
  jsonb_array_length(pg_temp.mcp(format('select public.mcp_get_reconciliation(%L::uuid)', pg_temp.id('rec1'))) -> 'lines'),
  2,
  'get_reconciliation lists the statement''s lines'
);

-- 7-10. Unclear a line: it no longer balances and cannot finish; clear it back.
select is(
  (pg_temp.mcp(format('select public.mcp_clear_reconciliation_lines(%L, %L::uuid, array[%L::uuid], false)',
    'f1387-u1', pg_temp.id('rec1'), pg_temp.id('m-fee'))) -> 'data' ->> 'difference_minor')::bigint,
  50000::bigint,
  'unclearing the fee leaves a difference of the fee'
);
select is(
  pg_temp.mcp(format('select public.mcp_set_reconciliation(%L, %L::uuid, %L, null)', 'f1387-f0', pg_temp.id('rec1'), 'finish')) -> 'error' ->> 'message',
  'the reconciliation does not balance',
  'it cannot finish while it does not balance'
);
select is(
  pg_temp.mcp(format('select public.mcp_clear_reconciliation_lines(%L, %L::uuid, array[%L::uuid], true)',
    'f1387-c1', pg_temp.id('rec1'), pg_temp.id('m-april'))) -> 'error' ->> 'message',
  'a line is not on this account''s statement',
  'a line after the statement date cannot clear'
);
select is(
  pg_temp.mcp(format('select public.mcp_undo(%L, %L, %L::uuid)', 'f1387-undo-u1', 'reconcile_clear', pg_temp.id('rec1'))) -> 'data' ->> 'kind',
  'reconcile_clear',
  'undo clears the fee again'
);

-- 11-15. Finish locks the cleared lines' money, not their coding.
select is(
  pg_temp.mcp(format('select public.mcp_set_reconciliation(%L, %L::uuid, %L, null)', 'f1387-f1', pg_temp.id('rec1'), 'finish')) -> 'data' ->> 'status',
  'finished',
  'it finishes once it balances'
);
-- A person's write: the app's RPCs run as the table owner with the user's claims.
select set_config('request.jwt.claim.sub', tests.get_supabase_uid('f1387_owner')::text, true),
  set_config('request.jwt.claims', json_build_object('sub', tests.get_supabase_uid('f1387_owner'), 'role', 'authenticated')::text, true);
select throws_ok(
  format('update public.transactions set amount_gross = -60000, amount_net = -60000, amount_original = 60000 where id = %L', pg_temp.id('m-fee')),
  'P0001', 'the line is reconciled',
  'a person cannot change a reconciled line''s amount'
);
select lives_ok(
  format('update public.transactions set description = %L where id = %L', 'Example bank fee', pg_temp.id('m-fee')),
  'but can still change its description and coding'
);
select set_config('request.jwt.claims', '', true), set_config('request.jwt.claim.sub', '', true);
-- A bank sync (no user) is not refused; the statement shows the change.
update public.transactions set amount_gross = -55000, amount_net = -55000, amount_original = 55000 where id = pg_temp.id('m-fee');
select is(
  (pg_temp.mcp(format('select public.mcp_get_reconciliation(%L::uuid)', pg_temp.id('rec1'))) -> 'changed_since' -> 0 ->> 'amount_minor')::bigint,
  -55000::bigint,
  'a sync''s later change to a reconciled line shows as changed_since'
);
select throws_ok(
  format('delete from public.transactions where id = %L', pg_temp.id('m-rent')),
  'P0001', 'the line is reconciled',
  'a reconciled line cannot be deleted'
);

-- 16-19. The next statement opens at this one's ending balance.
insert into r1387 values ('s2', pg_temp.mcp('select public.mcp_start_reconciliation(''f1387-s5'', ''acct-1'', ''2026-04-30'', 330000)'));
select is((select (r -> 'data' ->> 'opening_balance_minor')::bigint from r1387 where label = 's2'), 350000::bigint,
  'April opens at March''s ending balance');
insert into f1387 (label, id) select 'rec2', (r -> 'data' ->> 'reconciliation_id')::uuid from r1387 where label = 's2';
select is((select (r -> 'data' ->> 'difference_minor')::bigint from r1387 where label = 's2'), 0::bigint,
  'and April''s line balances it');
select is(
  pg_temp.mcp(format('select public.mcp_set_reconciliation(%L, %L::uuid, %L, %L)', 'f1387-r0', pg_temp.id('rec1'), 'reopen', 'Example')) -> 'error' ->> 'message',
  'reopen the later reconciliation first',
  'March cannot reopen while a later statement exists'
);
select is(
  pg_temp.mcp(format('select public.mcp_set_reconciliation(%L, %L::uuid, %L, null)', 'f1387-d1', pg_temp.id('rec2'), 'delete')) ->> 'ok',
  'true',
  'an open statement can be deleted'
);

-- 20-22. Reopen needs a reason, and goes to the audit trail.
select is(
  pg_temp.mcp(format('select public.mcp_set_reconciliation(%L, %L::uuid, %L, null)', 'f1387-r1', pg_temp.id('rec1'), 'reopen')) -> 'error' ->> 'code',
  'validation',
  'reopen without a reason is refused'
);
select is(
  pg_temp.mcp(format('select public.mcp_set_reconciliation(%L, %L::uuid, %L, %L)', 'f1387-r2', pg_temp.id('rec1'), 'reopen', 'Example bank corrected the fee')) -> 'data' ->> 'status',
  'open',
  'with a reason it reopens'
);
select is(
  (select a.meta ->> 'reason' from public.audit_log a
   where a.entity = 'bank_reconciliations' and a.entity_id = pg_temp.id('rec1') and a.action = 'update'
   order by a.id desc limit 1),
  'Example bank corrected the fee',
  'the reason is in the audit trail'
);

-- Undo follows the same rule as reopen, and a deleted statement comes back only if nothing took its place.
select is(
  pg_temp.mcp(format('select public.mcp_set_reconciliation(%L, %L::uuid, %L, null)', 'f1387-f2', pg_temp.id('rec1'), 'finish')) -> 'data' ->> 'status',
  'finished',
  'March finishes again'
);
insert into r1387 values ('s3', pg_temp.mcp('select public.mcp_start_reconciliation(''f1387-s6'', ''acct-1'', ''2026-04-30'', 330000)'));
insert into f1387 (label, id) select 'rec3', (r -> 'data' ->> 'reconciliation_id')::uuid from r1387 where label = 's3';
select is(
  pg_temp.mcp(format('select public.mcp_set_reconciliation(%L, %L::uuid, %L, null)', 'f1387-f3', pg_temp.id('rec3'), 'finish')) -> 'data' ->> 'status',
  'finished',
  'April finishes on March''s ending balance'
);
select is(
  pg_temp.mcp(format('select public.mcp_undo(%L, %L, %L::uuid)', 'f1387-undo-f2', 'reconcile_finish', pg_temp.id('rec1'))) -> 'error' ->> 'message',
  'reopen the later reconciliation first',
  'undoing March''s finish is refused while April is finished'
);
select is(
  pg_temp.mcp(format('select public.mcp_undo(%L, %L, %L::uuid)', 'f1387-undo-d1', 'reconcile_delete', pg_temp.id('rec2'))) -> 'error' ->> 'code',
  'conflict',
  'undoing the deleted April draft is a conflict once another April statement exists'
);
select is(
  pg_temp.mcp(format('select public.mcp_undo(%L, %L, %L::uuid)', 'f1387-undo-f3', 'reconcile_finish', pg_temp.id('rec3'))) -> 'data' ->> 'kind',
  'reconcile_finish',
  'undoing the latest finish reopens it'
);
select is(
  (select a.meta ->> 'reason' from public.audit_log a
   where a.entity = 'bank_reconciliations' and a.entity_id = pg_temp.id('rec3') and a.action = 'update'
   order by a.id desc limit 1),
  'undo reconcile_finish',
  'and the audit trail says it was an undo'
);

-- FLOW-1390. A viewer writes nothing.
insert into public.company_members (company_id, user_id, role) values (pg_temp.id('company'), tests.get_supabase_uid('f1387_other'), 'viewer');
insert into private.mcp_credentials (user_id, company_id, token_hash, pepper_kid, scope, expires_at)
values (tests.get_supabase_uid('f1387_other'), pg_temp.id('company'), 'hash-f1387-viewer-1', 'pepper-1', array['read','write'], now() + interval '90 days');
insert into f1387 (label, id) select 'viewer', id from private.mcp_credentials where token_hash = 'hash-f1387-viewer-1';
select is(
  pg_temp.mcp_as('f1387_other', 'select public.mcp_start_reconciliation(''f1387-v1'', ''acct-2'', ''2026-03-31'', -10000, 0)') -> 'error' ->> 'code',
  'forbidden',
  'a viewer cannot start a reconciliation'
);
select is(
  pg_temp.mcp_as('f1387_other', format('select public.mcp_clear_reconciliation_lines(%L, %L::uuid, array[%L::uuid], false)',
    'f1387-v2', pg_temp.id('rec3'), pg_temp.id('m-april'))) -> 'error' ->> 'code',
  'forbidden',
  'nor clear a line'
);
select is(
  pg_temp.mcp_as('f1387_other', format('select public.mcp_set_reconciliation(%L, %L::uuid, %L, null)', 'f1387-v3', pg_temp.id('rec3'), 'delete')) -> 'error' ->> 'code',
  'forbidden',
  'nor finish, reopen or delete one'
);
delete from private.mcp_credentials where token_hash = 'hash-f1387-viewer-1';
delete from public.company_members where user_id = tests.get_supabase_uid('f1387_other');

-- FLOW-1390. Undoing a delete is a conflict when another statement has cleared one of its lines since.
insert into r1387 values ('a2', pg_temp.mcp('select public.mcp_start_reconciliation(''f1387-a2'', ''acct-2'', ''2026-03-31'', -10000, 0)'));
insert into f1387 (label, id) select 'recA', (r -> 'data' ->> 'reconciliation_id')::uuid from r1387 where label = 'a2';
select is(
  (select (r -> 'data' ->> 'cleared_count')::integer from r1387 where label = 'a2'),
  1,
  'a statement of the other account clears its line'
);
select pg_temp.mcp(format('select public.mcp_set_reconciliation(%L, %L::uuid, %L, null)', 'f1387-a2-del', pg_temp.id('recA'), 'delete'));
insert into r1387 values ('b2', pg_temp.mcp('select public.mcp_start_reconciliation(''f1387-b2'', ''acct-2'', ''2026-03-15'', -10000, 0)'));
select is(
  pg_temp.mcp(format('select public.mcp_set_reconciliation(%L, %L::uuid, %L, null)', 'f1387-b2-fin',
    (select (r -> 'data' ->> 'reconciliation_id')::uuid from r1387 where label = 'b2'), 'finish')) -> 'data' ->> 'status',
  'finished',
  'an earlier statement clears the same line and finishes'
);
select is(
  pg_temp.mcp(format('select public.mcp_undo(%L, %L, %L::uuid)', 'f1387-undo-a2', 'reconcile_delete', pg_temp.id('recA'))) -> 'error' ->> 'code',
  'conflict',
  'so the deleted statement does not come back with that line'
);

-- FLOW-1390. A line a late sync dates on or before the last finished statement is listed apart.
insert into public.transactions (
  company_id, direction, doc_kind, line_status, amount_gross, amount_net, amount_original, vat_amount,
  vat_status, doc_date, cash_date, currency, source, external_id, idempotency_key, description, provider_meta
)
values (pg_temp.id('company'), 'expense', 'receipt', 'posted', -7000, -7000, 7000, 0, 'unknown',
  date '2026-03-25', date '2026-03-25', 'USD', 'mercury', 'm-late', 'f1387:m-late', 'Example late line',
  jsonb_build_object('account_id', 'acct-1'));
select is(
  pg_temp.mcp('select public.mcp_list_reconciliations(''acct-1'')') -> 'unreconciled_before_last' -> 0,
  jsonb_build_object('bank_account_id', 'acct-1', 'lines', 1, 'amount_minor', -7000),
  'list_reconciliations shows the late line under unreconciled_before_last'
);
select ok(
  position('private.flow_today()' in pg_get_functiondef('public.mcp_start_reconciliation(text,text,date,bigint,bigint,boolean)'::regprocedure)) > 0,
  'a start compares the statement date with the company''s local day'
);
select is(
  pg_temp.mcp(format(
    'select public.mcp_start_reconciliation(%L, %L, %L::date, 0, 0)',
    'f1387-future', 'acct-2', (private.flow_today() + 1)::text
  )) -> 'error' ->> 'message',
  'the statement date is after today',
  'a statement dated after the company''s local day is refused'
);

-- 23-24. Reads and another company.
select is(
  jsonb_array_length(pg_temp.mcp('select public.mcp_list_reconciliations(''acct-1'')') -> 'reconciliations'),
  2,
  'list_reconciliations lists the account''s statements'
);
select tests.authenticate_as('f1387_other');
select public.create_company('Example Bystander Co', true);
select is(public.mcp_get_reconciliation(pg_temp.id('rec1')), null, 'another company reads none of it');
reset role;
-- FLOW-1390: that company's owner, with a write token of their own company, writes none of it.
insert into private.mcp_credentials (user_id, company_id, token_hash, pepper_kid, scope, expires_at)
select tests.get_supabase_uid('f1387_other'), c.id, 'hash-f1387-other-1', 'pepper-1', array['read','write'], now() + interval '90 days'
from public.companies c where c.name = 'Example Bystander Co';
insert into f1387 (label, id) select 'other', id from private.mcp_credentials where token_hash = 'hash-f1387-other-1';
select is(
  pg_temp.mcp_as('f1387_other', format('select public.mcp_set_reconciliation(%L, %L::uuid, %L, %L)', 'f1387-o1', pg_temp.id('rec1'), 'reopen', 'Example'), 'other') -> 'error' ->> 'message',
  'reconciliation not found',
  'another company''s owner cannot reopen it'
);
select is(
  pg_temp.mcp_as('f1387_other', format('select public.mcp_clear_reconciliation_lines(%L, %L::uuid, array[%L::uuid], false)',
    'f1387-o2', pg_temp.id('rec3'), pg_temp.id('m-april')), 'other') -> 'error' ->> 'message',
  'reconciliation not found',
  'nor clear its lines'
);
select is(
  pg_temp.mcp_as('f1387_other', 'select public.mcp_start_reconciliation(''f1387-o3'', ''acct-1'', ''2026-05-31'', 0, 0)', 'other') -> 'error' ->> 'message',
  'bank account not found',
  'nor start one on its bank account'
);
select is(
  (select status from public.bank_reconciliations where id = pg_temp.id('rec1')),
  'finished',
  'and the statement is as it was'
);
-- A finished statement does not stop its company from being deleted.
select tests.authenticate_as('f1387_owner');
select lives_ok($$ select public.delete_company((select id from pg_temp.f1387 where label = 'company'), 'Example Reconcile Co') $$,
  'the company is deleted with a finished statement and its locked lines');
reset role;

select * from finish();
rollback;
