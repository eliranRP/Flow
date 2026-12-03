-- FLOW-1383 (decision 0272): the audit trail. Values before and after, every writer (user, mcp, system),
-- append-only, a hash chain per company that detects a change, a reason to reopen closed books, the
-- reversal of a journal entry, and the MCP reads. Fixed dates. @example.com only.

begin;

select plan(55);

do $users$
begin
  perform tests.create_supabase_user('f1383_owner', 'owner1383@example.com');
  perform tests.create_supabase_user('f1383_other', 'other1383@example.com');
end
$users$;

create temp table f1383 (label text primary key, id uuid);
grant all on f1383 to authenticated, service_role;

create or replace function pg_temp.id(p_label text)
returns uuid
language sql
set search_path = ''
as $$ select id from pg_temp.f1383 where label = p_label; $$;
grant execute on function pg_temp.id(text) to authenticated, service_role;

-- Runs p_sql as the owner's flow-mcp token and returns its jsonb.
create or replace function pg_temp.mcp(p_sql text)
returns jsonb
language plpgsql
set search_path = ''
as $$
declare
  uid uuid := tests.get_supabase_uid('f1383_owner');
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

create or replace function pg_temp.acct(p_name text)
returns uuid
language sql
set search_path = ''
as $$
  select a.id from public.accounts a
  left join public.categories c on c.id = a.category_id
  where a.company_id = pg_temp.id('company') and coalesce(c.name, a.name) = p_name
  order by a.category_id nulls first
  limit 1;
$$;
grant execute on function pg_temp.acct(text) to authenticated, service_role;

select tests.authenticate_as('f1383_owner');
select public.create_company('Example Audit Co', true);
reset role;
insert into f1383 (label, id) select 'company', id from public.companies where name = 'Example Audit Co';
select tests.authenticate_as('f1383_other');
select public.create_company('Example Bystander Co', true);
reset role;
insert into f1383 (label, id) select 'other_company', id from public.companies where name = 'Example Bystander Co';

select public.store_mcp_credential(
  tests.get_supabase_uid('f1383_owner'), 'hash-f1383-write-1', array['read','write'], now() + interval '90 days', 'pepper-1'
);
insert into f1383 (label, id) select 'write', id from private.mcp_credentials where token_hash = 'hash-f1383-write-1';

-- ---------------------------------------------------------------------------------------------
-- 1-6. The app's writes log their values.
-- ---------------------------------------------------------------------------------------------
select tests.authenticate_as('f1383_owner');
select public.upsert_project(null, 'Example Elm House', null, null, null);
reset role;
insert into f1383 (label, id) select 'elm', id from public.projects where name = 'Example Elm House';

select is(
  (select a.actor_kind || ':' || a.source || ':' || (a.actor_id = tests.get_supabase_uid('f1383_owner'))::text
   from public.audit_log a where a.entity = 'projects' and a.entity_id = pg_temp.id('elm') and a.action = 'insert'),
  'user:app:true',
  'an insert by the app is logged as the user, from the app'
);
select is(
  (select a.new_values ->> 'name' from public.audit_log a
   where a.entity = 'projects' and a.entity_id = pg_temp.id('elm') and a.action = 'insert'),
  'Example Elm House',
  'an insert logs the new row'
);

select tests.authenticate_as('f1383_owner');
select public.upsert_project(pg_temp.id('elm'), 'Example Elm Duplex', null, null, null);
select public.upsert_project(pg_temp.id('elm'), 'Example Elm Duplex', null, null, null);
reset role;
select is(
  (select count(*)::integer from public.audit_log a
   where a.entity = 'projects' and a.entity_id = pg_temp.id('elm') and a.action = 'update'),
  1,
  'an update that changes nothing logs nothing'
);
select is(
  (select a.old_values || a.new_values from public.audit_log a
   where a.entity = 'projects' and a.entity_id = pg_temp.id('elm') and a.action = 'update'),
  '{"name": "Example Elm Duplex"}'::jsonb,
  'an update logs only the changed columns (new over old in this check)'
);
select is(
  (select jsonb_build_object('old', a.old_values, 'new', a.new_values) from public.audit_log a
   where a.entity = 'projects' and a.entity_id = pg_temp.id('elm') and a.action = 'update'),
  '{"old": {"name": "Example Elm House"}, "new": {"name": "Example Elm Duplex"}}'::jsonb,
  'with the value before and the value after'
);

-- A write with no signed-in user (a sync, a job, a migration) is logged as system.
select set_config('request.jwt.claims', '', true), set_config('request.jwt.claim.sub', '', true);
update public.projects set status = 'finished' where id = pg_temp.id('elm');
select is(
  (select a.actor_kind || ':' || coalesce(a.actor_id::text, 'none') from public.audit_log a
   where a.entity = 'projects' and a.entity_id = pg_temp.id('elm') and a.action = 'update' and a.new_values ? 'status'),
  'system:none',
  'a write with no user is logged as system, no longer skipped'
);

-- ---------------------------------------------------------------------------------------------
-- 7-9. Secrets are never logged; legs are logged only for the parts a person writes.
-- ---------------------------------------------------------------------------------------------
select is(
  private.audit_clean('{"key_ciphertext": "x", "key_nonce": "y", "dek_ciphertext": "z", "dek_nonce": "w", "mercury_key": "m", "idempotency_key": "k", "name": "ok"}'::jsonb),
  '{"name": "ok"}'::jsonb,
  'encrypted keys, nonces and idempotency keys are dropped before logging'
);
select ok(
  (select count(*) = 3 from pg_trigger where tgname in ('legs_audit_insert', 'legs_audit_update', 'legs_audit_delete') and tgrelid = 'public.legs'::regclass),
  'legs are audited (FLOW-1394: one trigger per event, each running only for a part a person writes)'
);
select ok(
  (select count(*) = 30 from pg_trigger t
   where t.tgname in (
     'accounts_audit', 'legs_audit_insert', 'legs_audit_update', 'legs_audit_delete', 'journal_entries_audit', 'journal_counter_legs_audit', 'loans_audit',
     'loan_rates_audit', 'loan_category_switches_audit', 'loan_schedule_meta_audit', 'loan_schedule_rows_audit',
     'prepaid_schedules_audit', 'prepaid_rows_audit', 'prepaid_refunds_audit', 'transaction_files_audit',
     'transaction_notes_audit', 'invoice_paid_marks_audit', 'invoice_payment_links_audit',
     'invoice_match_dismissals_audit', 'transfer_matches_audit', 'recurring_overrides_audit',
     'recurring_matches_audit', 'recurring_handovers_audit', 'connector_connections_audit',
     'connector_skips_audit', 'company_integrations_audit', 'company_viewers_audit', 'project_values_audit',
     'utility_payers_audit', 'utility_refund_answers_audit')),
  'the 28 tables added are audited'
);

-- ---------------------------------------------------------------------------------------------
-- 10-20. A journal entry through flow-mcp, and its reversal.
-- ---------------------------------------------------------------------------------------------
insert into public.categories (company_id, name, kind, sort_order)
values (pg_temp.id('company'), 'Example depreciation', 'expense', 900);

insert into f1383 (label, id)
select 'je', (pg_temp.mcp(format(
  'select public.mcp_create_journal_entry(%L, %L::date, %L, %L, %L, %L::jsonb)',
  'f1383-je-1', '2026-01-31', 'USD', 'Example depreciation January', 'DEP-1',
  jsonb_build_array(
    jsonb_build_object('account_id', pg_temp.acct('Example depreciation'), 'amount_minor', 50000, 'project_id', pg_temp.id('elm')),
    jsonb_build_object('account_id', pg_temp.acct('Accumulated depreciation'), 'amount_minor', -50000, 'project_id', pg_temp.id('elm'))
  )
)) -> 'data' ->> 'id')::uuid;
select isnt(pg_temp.id('je'), null, 'the journal entry is booked through flow-mcp');

select is(
  (select a.actor_kind || ':' || a.source from public.audit_log a
   where a.entity = 'transactions' and a.entity_id = pg_temp.id('je') and a.action = 'insert'),
  'mcp:mcp:' || pg_temp.id('write')::text,
  'a flow-mcp write is logged as mcp, with its credential'
);
select ok(
  exists (select 1 from public.audit_log a where a.entity = 'journal_entries' and a.entity_id = pg_temp.id('je')),
  'the journal entry row is logged too'
);

create temp table res_1383 (label text primary key, r jsonb);
grant all on res_1383 to authenticated, service_role;

insert into res_1383 values ('rev', pg_temp.mcp(format(
  'select public.mcp_reverse_journal_entry(%L, %L::uuid, %L::date, %L)',
  'f1383-rev-1', pg_temp.id('je'), '2026-02-01', 'Example booked on the wrong property')));
select is((select r ->> 'ok' from res_1383 where label = 'rev'), 'true', 'the entry is reversed');
insert into f1383 (label, id) select 'rev', (r -> 'data' ->> 'id')::uuid from res_1383 where label = 'rev';
select is(
  (select r -> 'data' ->> 'reverses_id' from res_1383 where label = 'rev'),
  pg_temp.id('je')::text,
  'the reversal names the entry it reverses'
);
select is(
  (select j.reverses_id from public.journal_entries j where j.transaction_id = pg_temp.id('rev')),
  pg_temp.id('je'),
  'and journal_entries links the two'
);
select is(
  (select sum(l.amount_minor)::bigint from public.legs l
   where l.transaction_id in (pg_temp.id('je'), pg_temp.id('rev')) and l.leg_kind in ('item', 'journal') and not l.draft
     and l.account_id = pg_temp.acct('Example depreciation')),
  0::bigint,
  'the two entries net to zero on the expense'
);
select is(
  (select sum(l.amount_minor)::bigint from public.legs l
   where l.transaction_id in (pg_temp.id('je'), pg_temp.id('rev')) and l.leg_kind in ('item', 'journal') and not l.draft
     and l.account_id = pg_temp.acct('Accumulated depreciation')),
  0::bigint,
  'and on accumulated depreciation'
);
select is(
  (select coalesce(sum(l.amount_net), 0)::bigint from private.pnl_lines l
   where l.company_id = pg_temp.id('company') and l.in_pnl and l.transaction_id in (pg_temp.id('je'), pg_temp.id('rev'))),
  0::bigint,
  'and the P&L nets to zero: the reversal is a negative expense'
);
select is(
  (select t.direction::text || ':' || t.amount_net from public.transactions t where t.id = pg_temp.id('rev')),
  'expense:50000',
  'the reversal keeps the entry''s direction, with the opposite amount'
);
select is(
  (select t.doc_date || ':' || t.description from public.transactions t where t.id = pg_temp.id('rev')),
  '2026-02-01:Reversal: Example depreciation January',
  'the reversal is dated as asked and says what it reverses'
);
select is(
  pg_temp.mcp(format('select public.mcp_reverse_journal_entry(%L, %L::uuid, %L::date, %L)',
    'f1383-rev-1', pg_temp.id('je'), '2026-02-01', 'Example booked on the wrong property')) -> 'data' ->> 'id',
  pg_temp.id('rev')::text,
  'the same key replays the same reversal'
);
select is(
  pg_temp.mcp(format('select public.mcp_reverse_journal_entry(%L, %L::uuid, null, null)',
    'f1383-rev-2', pg_temp.id('je'))) -> 'error' ->> 'message',
  'the entry is already reversed',
  'an entry is reversed once'
);
select is(
  pg_temp.mcp(format('select public.mcp_reverse_journal_entry(%L, %L::uuid, null, null)',
    'f1383-rev-3', pg_temp.id('elm'))) -> 'error' ->> 'message',
  'transaction not found',
  'an id that is not a line is not found'
);
select is(
  pg_temp.mcp(format('select public.mcp_undo(%L, %L, %L::uuid)', 'f1383-undo-0', 'journal_entry', pg_temp.id('je'))) -> 'error' ->> 'message',
  'the entry is reversed: undo the reversal first',
  'the reversed entry cannot be undone while its reversal stands'
);
select is(
  pg_temp.mcp(format('select public.mcp_undo(%L, %L, %L::uuid)', 'f1383-undo-1', 'journal_entry', pg_temp.id('rev'))) ->> 'ok',
  'true',
  'undo (kind journal_entry, the reversal''s id) removes the reversal'
);
select is(
  pg_temp.mcp(format('select public.mcp_reverse_journal_entry(%L, %L::uuid, %L::date, null)',
    'f1383-rev-4', pg_temp.id('je'), '2026-02-02')) ->> 'ok',
  'true',
  'and the entry can be reversed again'
);
select is(
  (select a.meta ->> 'reason' from public.audit_log a
   where a.entity = 'transactions' and a.entity_id = pg_temp.id('rev') and a.action = 'insert'),
  'Example booked on the wrong property',
  'the reason is in the audit log'
);

-- ---------------------------------------------------------------------------------------------
-- 21-26. Reopening closed books needs a reason; the log shows what changed after the close.
-- ---------------------------------------------------------------------------------------------
select is(
  pg_temp.mcp(format('select public.mcp_set_books_closed_through(%L, %L::date)', 'f1383-close-1', '2026-01-31')) ->> 'ok',
  'true',
  'the owner closes the books without a reason'
);
select is(
  pg_temp.mcp(format('select public.mcp_set_books_closed_through(%L, %L::date)', 'f1383-close-1', '2026-01-31')) -> 'data',
  '{"books_closed_through": "2026-01-31", "previous": null, "undo_kind": "books_closed"}'::jsonb,
  'the close answers without a reason key'
);
select is(
  pg_temp.mcp(format('select public.mcp_set_books_closed_through(%L, %L::date)', 'f1383-open-1', '2025-12-31')) -> 'error' ->> 'message',
  'a reason is required to reopen closed books',
  'moving the date back without a reason is refused'
);
select is(
  pg_temp.mcp(format('select public.mcp_set_books_closed_through(%L, null, %L)', 'f1383-open-2', 'no')) -> 'error' ->> 'code',
  'validation',
  'a reason under 3 characters is a validation error'
);
select is(
  pg_temp.mcp(format('select public.mcp_set_books_closed_through(%L, %L::date, %L)', 'f1383-open-3', '2025-12-31',
    'Example late bank fee for January')) -> 'data' ->> 'reason',
  'Example late bank fee for January',
  'with a reason it reopens, and answers the reason'
);
select is(
  pg_temp.mcp(format('select public.mcp_set_books_closed_through(%L, %L::date, %L)', 'f1383-open-3', '2025-12-31',
    'Example another reason')) -> 'error' ->> 'code',
  'conflict',
  'the same key with another reason is a conflict, not a replay'
);
select is(
  (select jsonb_agg(e -> 'reason' order by e ->> 'id') from jsonb_array_elements(
    pg_temp.mcp('select public.mcp_changes_after_close(10, 0)') -> 'entries') e),
  '[null, "Example late bank fee for January"]'::jsonb,
  'get_changes_after_close lists both moves of the date, the reopen with its reason'
);

-- ---------------------------------------------------------------------------------------------
-- 27-31. Append-only.
-- ---------------------------------------------------------------------------------------------
select throws_ok(
  $$update public.audit_log set entity = 'x' where id = (select max(id) from public.audit_log)$$,
  '42501', 'the audit log is append-only', 'an update is refused, even for the database owner');
select throws_ok(
  $$delete from public.audit_log where id = (select max(id) from public.audit_log)$$,
  '42501', 'the audit log is append-only', 'a delete is refused');
select throws_ok(
  $$truncate public.audit_log$$,
  '42501', 'the audit log is append-only', 'a truncate is refused');
select ok(
  not has_table_privilege('service_role', 'public.audit_log', 'UPDATE')
    and not has_table_privilege('service_role', 'public.audit_log', 'DELETE')
    and not has_table_privilege('authenticated', 'public.audit_log', 'INSERT'),
  'neither the service role nor a client holds update or delete, and a client cannot insert'
);
insert into public.audit_log (company_id, action, entity, row_hash, chain_seq)
values (pg_temp.id('company'), 'test', 'forged', '\x00', 99);
select is(
  (select coalesce(a.row_hash::text, 'null') || ':' || coalesce(a.chain_seq::text, 'null')
   from public.audit_log a where a.entity = 'forged'),
  'null:null',
  'an insert cannot set the chain'
);

-- ---------------------------------------------------------------------------------------------
-- 32-37. The hash chain.
-- ---------------------------------------------------------------------------------------------
select cmp_ok(private.audit_seal(), '>', 0, 'the sealer seals the new rows');
select is(
  (select count(*)::integer from public.audit_log a where a.company_id = pg_temp.id('company') and a.row_hash is null),
  0,
  'every row of the company is sealed'
);
select is(
  pg_temp.mcp('select public.mcp_verify_audit_trail()') ->> 'ok',
  'true',
  'verify_audit_trail finds the chain intact'
);
select is(
  (pg_temp.mcp('select public.mcp_verify_audit_trail()') ->> 'checked')::integer,
  (select count(*)::integer from public.audit_log a where a.company_id = pg_temp.id('company')),
  'and checks every row'
);
-- The table's owner switches the guard off and edits a sealed row (decision 0272: the limit of the guard).
alter table public.audit_log disable trigger audit_log_append_only;
update public.audit_log set new_values = '{"name": "Example Tampered"}'::jsonb
where entity = 'projects' and entity_id = pg_temp.id('elm') and action = 'insert';
alter table public.audit_log enable trigger audit_log_append_only;
select is(
  pg_temp.mcp('select public.mcp_verify_audit_trail()') ->> 'ok',
  'false',
  'a changed row breaks the chain'
);
select is(
  (pg_temp.mcp('select public.mcp_verify_audit_trail()') ->> 'first_bad_id')::bigint,
  (select a.id from public.audit_log a where a.entity = 'projects' and a.entity_id = pg_temp.id('elm') and a.action = 'insert'),
  'at the row that was changed'
);

-- The 7-year purge removes only a prefix of a chain: an old row sealed after a newer one stays.
insert into public.audit_log (company_id, action, entity, created_at)
values ('00000000-0000-4000-8000-000000001383', 'test', 'old-a', now() - interval '8 years');
insert into public.audit_log (company_id, action, entity) values ('00000000-0000-4000-8000-000000001383', 'test', 'new-b');
select private.audit_seal();
insert into public.audit_log (company_id, action, entity, created_at)
values ('00000000-0000-4000-8000-000000001383', 'test', 'old-c', now() - interval '8 years');
select private.audit_seal();
select cmp_ok(private.audit_purge(), '>=', 1, 'the purge removes rows older than 7 years');
select is(
  (select array_agg(a.entity order by a.chain_seq) from public.audit_log a
   where a.company_id = '00000000-0000-4000-8000-000000001383'),
  array['new-b', 'old-c'],
  'but only the chain''s prefix: the old row sealed after a newer one stays'
);
select is(
  private.audit_verify('00000000-0000-4000-8000-000000001383') ->> 'ok',
  'true',
  'and the rest still verifies'
);

-- ---------------------------------------------------------------------------------------------
-- 38-42. The MCP reads.
-- ---------------------------------------------------------------------------------------------
select is(
  jsonb_array_length(pg_temp.mcp(format('select public.mcp_audit_log(%L, %L::uuid, null, null, null, null, 50, 0)',
    'projects', pg_temp.id('elm'))) -> 'entries'),
  (select count(*)::integer from public.audit_log a where a.entity = 'projects' and a.entity_id = pg_temp.id('elm')),
  'get_audit_log filters by entity and row'
);
select is(
  pg_temp.mcp('select public.mcp_audit_log(null, null, null, null, null, null, 1, 0)') ->> 'has_more',
  'true',
  'and pages'
);
select ok(
  (select bool_and(e ->> 'entity' in ('transactions', 'journal_entries', 'legs', 'journal_counter_legs'))
   from jsonb_array_elements(pg_temp.mcp(format('select public.mcp_record_history(%L::uuid, 200)', pg_temp.id('je'))) -> 'entries') e)
  and jsonb_array_length(pg_temp.mcp(format('select public.mcp_record_history(%L::uuid, 200)', pg_temp.id('je'))) -> 'entries') >= 2,
  'get_record_history holds the line and the rows that point at it'
);
select is(
  pg_temp.mcp(format('select public.mcp_record_history(%L::uuid, 200)', gen_random_uuid())),
  null,
  'an unknown line has no history'
);
select tests.authenticate_as('f1383_other');
select is(
  (select count(*)::integer from jsonb_array_elements(
    public.mcp_audit_log(null, pg_temp.id('elm'), null, null, null, null, 200, 0) -> 'entries')),
  0,
  'another company reads none of it'
);
reset role;

-- ---------------------------------------------------------------------------------------------
-- 43-44. The log outlives the company; only the company row's delete is logged.
-- ---------------------------------------------------------------------------------------------
create temp table f1383_last as select max(id) as last_id from public.audit_log;
select tests.authenticate_as('f1383_owner');
select public.delete_company(pg_temp.id('company'), 'Example Audit Co');
reset role;
select ok(
  (select count(*) > 10 from public.audit_log a where a.company_id = pg_temp.id('company')),
  'the deleted company''s audit rows are kept'
);
select is(
  (select array_agg(a.action || ':' || a.entity) from public.audit_log a
   where a.company_id = pg_temp.id('company') and a.id > (select last_id from f1383_last)),
  array['delete:companies'],
  'and its delete wrote one row, the company''s'
);

select * from finish();
rollback;
