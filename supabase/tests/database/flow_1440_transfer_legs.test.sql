-- FLOW-1440 (decision 0284): a skipped own-account transfer's posted leg is kept outside the ledger
-- and counts on a bank reconciliation. The sync sends it with its skip; a void or the same id imported
-- as a ledger line removes it; a statement clears it beside the ledger lines, undoes, finishes, shows a
-- later change, and reports a late leg. Nobody but the sync writes a leg. @example.com only.

begin;

select plan(30);

select tests.create_supabase_user('f1440_owner', 'owner1440@example.com');
select tests.create_supabase_user('f1440_other', 'other1440@example.com');

create temp table f1440 (label text primary key, id uuid);
grant all on f1440 to authenticated, service_role;
create temp table r1440 (label text primary key, r jsonb);
grant all on r1440 to authenticated, service_role;
create or replace function pg_temp.id(p_label text)
returns uuid language sql set search_path = '' as $$ select id from pg_temp.f1440 where label = p_label; $$;
grant execute on function pg_temp.id(text) to authenticated, service_role;

create or replace function pg_temp.mcp(p_sql text)
returns jsonb
language plpgsql
set search_path = ''
as $$
declare
  uid uuid := tests.get_supabase_uid('f1440_owner');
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

-- One sync run as the service role.
create or replace function pg_temp.run(p_lines jsonb, p_skips jsonb)
returns void language plpgsql set search_path = '' as $$
begin
  perform set_config('request.jwt.claim.sub', '', true);
  perform set_config('request.jwt.claim.role', 'service_role', true);
  perform set_config('request.jwt.claims', '{"role":"service_role"}', true);
  set local role service_role;
  perform public.upsert_connector_lines(pg_temp.id('company'), 'mercury'::public.connector_provider,
    jsonb_build_object('lines', p_lines, 'removed_ids', '[]'::jsonb, 'complete', false, 'skips', p_skips), null, null);
  reset role;
  perform set_config('request.jwt.claims', '', true);
end; $$;

-- A skip as the sync sends it; a null amount sends no leg (pending).
create or replace function pg_temp.sk(p_ext text, p_acct text, p_amount bigint, p_date date,
  p_reason text default 'own_account_transfer')
returns jsonb language sql set search_path = '' as $$
  select jsonb_build_object('external_id', p_ext, 'reason', p_reason)
    || case when p_amount is null then '{}'::jsonb else jsonb_build_object('leg', jsonb_build_object(
      'account_id', p_acct, 'amount_minor', p_amount, 'cash_date', p_date, 'currency', 'USD')) end;
$$;

create or replace function pg_temp.legs(p_where text default 'true')
returns integer language plpgsql set search_path = '' as $$
declare n integer;
begin
  execute format('select count(*) from public.bank_transfer_legs g where g.company_id = %L and %s',
    pg_temp.id('company'), p_where) into n;
  return n;
end; $$;

select tests.authenticate_as('f1440_owner');
select public.create_company('Example Transfer Co', true);
reset role;
insert into f1440 (label, id) select 'company', id from public.companies where name = 'Example Transfer Co';
select public.store_mcp_credential(
  tests.get_supabase_uid('f1440_owner'), 'hash-f1440-write-1', array['read','write'], now() + interval '90 days', 'pepper-1'
);
insert into f1440 (label, id) select 'write', id from private.mcp_credentials where token_hash = 'hash-f1440-write-1';

-- One ledger line on acct-1: March rent.
insert into public.transactions (
  company_id, direction, doc_kind, line_status, amount_gross, amount_net, amount_original, vat_amount,
  vat_status, doc_date, cash_date, currency, source, external_id, idempotency_key, description, provider_meta
)
values (pg_temp.id('company'), 'income', 'receipt', 'posted', 300000, 300000, 300000, 0, 'unknown',
  '2026-03-05', '2026-03-05', 'USD', 'mercury', 'm-rent', 'f1440:m-rent', 'Example rent', '{"account_id": "acct-1"}');

-- 1-4. The sync keeps the posted legs, and nothing else.
select pg_temp.run('[]'::jsonb, jsonb_build_array(
  pg_temp.sk('x-out', 'acct-1', -50000, '2026-03-10'),
  pg_temp.sk('x-in', 'acct-2', 50000, '2026-03-10'),
  pg_temp.sk('x-pending', 'acct-1', null, null),
  jsonb_build_object('external_id', 'x-bad', 'reason', 'own_account_transfer',
    'leg', jsonb_build_object('account_id', 'acct-1', 'amount_minor', 'abc', 'cash_date', '2026-03-11', 'currency', 'USD')),
  pg_temp.sk('x-card', 'acct-1', -12000, '2026-03-12', 'not_own_account') - 'leg'
));
select is(pg_temp.legs(), 2, 'the two posted legs are kept; a pending skip, a bad leg and a plain skip are not');
select is(
  (select string_agg(g.external_id || ':' || g.bank_account_id || ':' || g.amount_minor || ':' || g.cash_date, ',' order by g.external_id)
   from public.bank_transfer_legs g where g.company_id = pg_temp.id('company')),
  'x-in:acct-2:50000:2026-03-10,x-out:acct-1:-50000:2026-03-10',
  'each leg is signed and on its own account'
);
select is(
  (select count(*)::integer from public.transactions t where t.company_id = pg_temp.id('company') and t.external_id like 'x-%'),
  0,
  'no leg reaches the ledger'
);
select pg_temp.run('[]'::jsonb, jsonb_build_array(pg_temp.sk('x-out', 'acct-1', -50000, '2026-03-10')));
select is(pg_temp.legs(), 2, 'the same leg again is the same row');
select lives_ok(
  $$select pg_temp.run('[]'::jsonb, jsonb_build_array(
    jsonb_build_object('external_id', 'x-zero', 'reason', 'own_account_transfer',
      'leg', jsonb_build_object('account_id', 'acct-1', 'amount_minor', 0, 'cash_date', '2026-03-10', 'currency', 'USD')),
    jsonb_build_object('external_id', 'x-case', 'reason', 'own_account_transfer',
      'leg', jsonb_build_object('account_id', 'acct-1', 'amount_minor', -100, 'cash_date', '2026-03-10', 'currency', 'usd'))
  ))$$,
  'a zero amount or a lowercase currency does not abort the sync'
);
select is(pg_temp.legs('g.external_id in (''x-zero'', ''x-case'')'), 0, 'and neither leg is stored');

-- 5-8. A statement clears the account's ledger line and its leg.
insert into r1440 values ('s1',
  pg_temp.mcp('select public.mcp_start_reconciliation(''f1440-s1'', ''acct-1'', ''2026-03-31'', 350000, 100000)'));
insert into f1440 (label, id) select 'rec1', (r -> 'data' ->> 'reconciliation_id')::uuid from r1440 where label = 's1';
select is(
  (select (r -> 'data' ->> 'cleared_count') || ':' || (r -> 'data' ->> 'cleared_minor') || ':' || (r -> 'data' ->> 'difference_minor')
   from r1440 where label = 's1'),
  '2:250000:0',
  'the rent and the transfer out clear, and the statement balances'
);
select is(
  (select l ->> 'transfer' from jsonb_array_elements(
     pg_temp.mcp(format('select public.mcp_get_reconciliation(%L::uuid)', pg_temp.id('rec1'))) -> 'lines') l
   where (l ->> 'amount_minor')::bigint = -50000),
  'true',
  'the leg is listed as a transfer'
);
insert into f1440 (label, id) select 'leg-out', g.id from public.bank_transfer_legs g
where g.company_id = pg_temp.id('company') and g.external_id = 'x-out';
select is(
  pg_temp.mcp(format('select public.mcp_clear_reconciliation_lines(%L, %L::uuid, array[%L::uuid], false)',
    'f1440-u1', pg_temp.id('rec1'), pg_temp.id('leg-out'))) -> 'data' ->> 'difference_minor',
  '50000',
  'uncleared, the leg leaves the statement off by its amount'
);
select is(
  (select count(*)::integer from private.reconcile_candidates(pg_temp.id('company'), pg_temp.id('rec1')) q
   where q.transfer and not q.cleared),
  1,
  'the uncleared leg is still a candidate'
);

-- 9-10. Undo puts the leg back as it was: cleared.
select is(
  pg_temp.mcp(format('select public.mcp_undo(%L, %L, %L::uuid)', 'f1440-undo-u1', 'reconcile_clear', pg_temp.id('rec1'))) -> 'data' ->> 'kind',
  'reconcile_clear',
  'the un-clear undoes'
);
select is(
  pg_temp.mcp(format('select public.mcp_get_reconciliation(%L::uuid)', pg_temp.id('rec1'))) ->> 'difference_minor',
  '0',
  'after the undo the leg is cleared again and the statement balances'
);

-- 11. Finish.
select is(
  pg_temp.mcp(format('select public.mcp_set_reconciliation(%L, %L::uuid, %L, null)', 'f1440-f1', pg_temp.id('rec1'), 'finish')) -> 'data' ->> 'status',
  'finished',
  'the statement with the leg cleared finishes'
);

-- A later sync can correct a cleared leg. The statement keeps what it cleared and lists the difference.
select pg_temp.run('[]'::jsonb, jsonb_build_array(pg_temp.sk('x-out', 'acct-1', -40000, '2026-03-11')));
select is(
  (select g.amount_minor::text || ':' || g.cash_date from public.bank_transfer_legs g
   where g.company_id = pg_temp.id('company') and g.external_id = 'x-out'),
  '-40000:2026-03-11',
  'a later sync replaces the cleared leg''s amount and day'
);
select is(
  (select c ->> 'transfer' || ':' || (c ->> 'removed') || ':' || (c ->> 'amount_minor') || ':' || (c ->> 'cash_date')
     || ':' || (c ->> 'cleared_amount_minor') || ':' || (c ->> 'cleared_cash_date')
   from jsonb_array_elements(
     pg_temp.mcp(format('select public.mcp_get_reconciliation(%L::uuid)', pg_temp.id('rec1'))) -> 'changed_since') c),
  'true:false:-40000:2026-03-11:-50000:2026-03-10',
  'the statement shows the corrected leg against what it cleared'
);
select pg_temp.run('[]'::jsonb, jsonb_build_array(pg_temp.sk('x-out', 'acct-1', -50000, '2026-03-10')));
select is(
  (select count(*)::integer from jsonb_array_elements(
     pg_temp.mcp(format('select public.mcp_get_reconciliation(%L::uuid)', pg_temp.id('rec1'))) -> 'changed_since') c),
  0,
  'the original amount and day again drop the leg out of changed_since'
);

-- 12-13. A late leg before the finished statement is reported; it is not on the statement.
select pg_temp.run('[]'::jsonb, jsonb_build_array(pg_temp.sk('x-late', 'acct-1', -7000, '2026-03-15')));
select is(
  (select u ->> 'lines' || ':' || (u ->> 'amount_minor') from jsonb_array_elements(
     pg_temp.mcp('select public.mcp_list_reconciliations(''acct-1'')') -> 'unreconciled_before_last') u),
  '1:-7000',
  'a late leg before the last finished statement is reported'
);
select is(
  pg_temp.mcp(format('select public.mcp_get_reconciliation(%L::uuid)', pg_temp.id('rec1'))) ->> 'cleared_minor',
  '250000',
  'a finished statement keeps what it cleared'
);

-- 14-15. Mercury voids the cleared transfer: the leg is removed and the statement shows it.
select pg_temp.run('[]'::jsonb, jsonb_build_array(jsonb_build_object('external_id', 'x-out', 'reason', 'void_status')));
select is(pg_temp.legs('g.removed_at is not null'), 1, 'a void removes the leg');
select is(
  (select c ->> 'transfer' || ':' || (c ->> 'removed') from jsonb_array_elements(
     pg_temp.mcp(format('select public.mcp_get_reconciliation(%L::uuid)', pg_temp.id('rec1'))) -> 'changed_since') c),
  'true:true',
  'the statement shows the removed leg under changed_since'
);
select pg_temp.run('[]'::jsonb, jsonb_build_array(pg_temp.sk('x-out', 'acct-1', -50000, '2026-03-10')));
select is(pg_temp.legs('g.external_id = ''x-out'' and g.removed_at is null'), 1,
  'a voided leg comes back when the transfer is posted again');
select is(
  (select count(*)::integer from jsonb_array_elements(
     pg_temp.mcp(format('select public.mcp_get_reconciliation(%L::uuid)', pg_temp.id('rec1'))) -> 'changed_since') c),
  0,
  'and the statement no longer lists it as removed'
);

-- 16. The same id imported as a ledger line (its other account no longer synced): the line counts.
select pg_temp.run(jsonb_build_array(jsonb_build_object(
  'source', 'mercury', 'external_id', 'x-in', 'direction', 'income', 'line_status', 'posted', 'doc_kind', 'invoice_receipt',
  'pnl_role', null, 'currency', 'USD', 'amount_original', 50000, 'amount_negated', false,
  'doc_date', '2026-03-10', 'cash_date', '2026-03-10', 'description', 'Example transfer in', 'category_hint', 'העברות',
  'vat', jsonb_build_object('amount', 0, 'status', 'source'), 'provider_meta', jsonb_build_object('account_id', 'acct-2'))),
  '[]'::jsonb);
select is(pg_temp.legs('g.external_id = ''x-in'' and g.removed_at is not null'), 1,
  'a leg imported as a ledger line is removed, so it is not counted twice');

-- Undoing a delete is a conflict when another statement has cleared the leg since. The statement
-- holds only the leg, so this is the leg check and not the same check on a ledger line.
insert into public.transactions (
  company_id, direction, doc_kind, line_status, amount_gross, amount_net, amount_original, vat_amount,
  vat_status, doc_date, cash_date, currency, source, external_id, idempotency_key, description, provider_meta
)
values (pg_temp.id('company'), 'income', 'receipt', 'posted', 8000, 8000, 8000, 0, 'unknown',
  '2026-03-05', '2026-03-05', 'USD', 'mercury', 'm-acct3', 'f1440:m-acct3', 'Example acct-3 receipt',
  '{"account_id": "acct-3"}');
select pg_temp.run('[]'::jsonb, jsonb_build_array(pg_temp.sk('x-only', 'acct-3', -8000, '2026-03-10')));
insert into r1440 values ('c1',
  pg_temp.mcp('select public.mcp_start_reconciliation(''f1440-c1'', ''acct-3'', ''2026-03-31'', 0, 0)'));
insert into f1440 (label, id) select 'recC', (r -> 'data' ->> 'reconciliation_id')::uuid from r1440 where label = 'c1';
insert into f1440 (label, id) select 'm-acct3', t.id from public.transactions t
where t.company_id = pg_temp.id('company') and t.external_id = 'm-acct3';
insert into r1440 values ('c1-line',
  pg_temp.mcp(format('select public.mcp_clear_reconciliation_lines(%L, %L::uuid, array[%L::uuid], false)',
    'f1440-c1-line', pg_temp.id('recC'), pg_temp.id('m-acct3'))));
select is(
  (select count(*)::integer from public.bank_reconciliation_lines l where l.reconciliation_id = pg_temp.id('recC')),
  0,
  'the statement keeps only the leg'
);
insert into r1440 values ('c1-del',
  pg_temp.mcp(format('select public.mcp_set_reconciliation(%L, %L::uuid, %L, null)',
    'f1440-c1-del', pg_temp.id('recC'), 'delete')));
insert into r1440 values ('c2',
  pg_temp.mcp('select public.mcp_start_reconciliation(''f1440-c2'', ''acct-3'', ''2026-03-15'', 0, 0)'));
select is(
  pg_temp.mcp(format('select public.mcp_set_reconciliation(%L, %L::uuid, %L, null)', 'f1440-c2-fin',
    (select (r -> 'data' ->> 'reconciliation_id')::uuid from r1440 where label = 'c2'), 'finish')) -> 'data' ->> 'status',
  'finished',
  'an earlier statement clears the same leg and finishes'
);
select is(
  pg_temp.mcp(format('select public.mcp_undo(%L, %L, %L::uuid)', 'f1440-undo-c1', 'reconcile_delete', pg_temp.id('recC'))) -> 'error' ->> 'code',
  'conflict',
  'so the deleted statement does not come back with that leg'
);

-- 17-20. Only the sync writes a leg; another company sees none.
select tests.authenticate_as('f1440_other');
select is((select count(*)::integer from public.bank_transfer_legs), 0, 'another company reads no leg');
select throws_ok(
  $$insert into public.bank_transfer_legs (company_id, provider, external_id, bank_account_id, currency, amount_minor, cash_date, reason)
    values (gen_random_uuid(), 'mercury', 'x', 'a', 'USD', 1, '2026-03-01', 'own_account_transfer')$$,
  '42501', null, 'a person cannot write a leg'
);
reset role;
select is(
  has_function_privilege('authenticated', 'private.save_transfer_legs(uuid,public.connector_provider,jsonb)', 'execute'),
  false,
  'save_transfer_legs is not callable by a person'
);
select is(
  (select count(*)::integer from public.connector_connections where provider = 'mercury' and sync_cursor is not null),
  0,
  'every Mercury connection rereads its history once'
);

select * from finish();
rollback;
