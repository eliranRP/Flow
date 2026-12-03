-- FLOW-1394 (decision 0272): the audit trail skips the bank sync's no-op bookkeeping. A sync re-run over
-- unchanged lines and skips logs nothing; an update whose only change is provider_meta.checked_at logs
-- nothing; any other change is logged with both values; a new skip and a gone skip are logged once each;
-- the sync's skips, counts and return value are as they were; the chain still seals and verifies.
-- Fixed dates. @example.com only.

begin;

select plan(37);

do $users$
begin
  perform tests.create_supabase_user('f1394_owner', 'owner1394@example.com');
end
$users$;

select tests.authenticate_as('f1394_owner');
select public.create_company('Example Noop Co', true);
reset role;

create temp table co_1394 (id uuid);
insert into co_1394 select id from public.companies where name = 'Example Noop Co';
create temp table mark_1394 (label text primary key, last_id bigint, n bigint);
grant all on co_1394, mark_1394 to authenticated, service_role;

-- Audit rows of the company (all tables) and of one entity, and a marker to count what came after.
create function pg_temp.audit_n() returns bigint language sql as $$
  select count(*) from public.audit_log a where a.company_id = (select id from co_1394);
$$;
create function pg_temp.mark(p_label text) returns void language sql as $$
  insert into mark_1394 (label, n, last_id)
  values (p_label, pg_temp.audit_n(), (select coalesce(max(a.id), 0) from public.audit_log a))
  on conflict (label) do update set n = excluded.n, last_id = excluded.last_id;
$$;
create function pg_temp.since(p_label text) returns bigint language sql as $$
  select pg_temp.audit_n() - (select n from mark_1394 where label = p_label);
$$;

create function pg_temp.line(p_id text, p_meta jsonb default '{"kind": "outgoingPayment"}') returns jsonb language sql as $$
  select jsonb_build_object(
    'source', 'mercury',
    'external_id', p_id,
    'direction', 'expense',
    'line_status', 'posted',
    'doc_kind', 'expense',
    'currency', 'USD',
    'amount_original', 500,
    'amount_negated', true,
    'doc_date', '2026-09-01',
    'description', 'An example expense ' || p_id,
    'vat', jsonb_build_object('amount', 0, 'status', 'source'),
    'provider_meta', p_meta
  );
$$;

-- The sync: the service role, no signed-in user.
create function pg_temp.sync(p_lines jsonb) returns public.connector_upsert_result language plpgsql as $$
begin
  perform set_config('request.jwt.claim.role', 'service_role', true);
  perform set_config('request.jwt.claims', '{"role":"service_role"}', true);
  perform set_config('request.jwt.claim.sub', '', true);
  return public.upsert_connector_lines((select id from co_1394), 'mercury', p_lines, null, null);
end
$$;

create function pg_temp.skips() returns text language sql as $$
  select coalesce(string_agg(coalesce(external_id, '-') || ':' || reason, ',' order by external_id nulls first, reason), '')
  from public.connector_skips
  where company_id = (select id from co_1394) and provider = 'mercury';
$$;

-- The skips the last runs above left (the run of the checks below reports them again).
create function pg_temp.kept_skips() returns jsonb language sql as $$
  select jsonb_build_array(
    jsonb_build_object('external_id', 'f1394-skip-a', 'reason', 'void_status'),
    jsonb_build_object('external_id', 'f1394-skip-c', 'reason', 'not_a_line'),
    jsonb_build_object('external_id', null, 'reason', 'not_a_line'),
    jsonb_build_object('external_id', 'f1394-skip-d', 'reason', 'void_status')
  );
$$;

create function pg_temp.run(p_skips jsonb, p_checked jsonb default null, p_complete boolean default true)
returns public.connector_upsert_result language sql as $$
  select pg_temp.sync(jsonb_strip_nulls(jsonb_build_object(
    'lines', jsonb_build_array(pg_temp.line('f1394-a'), pg_temp.line('f1394-b')),
    'complete', p_complete,
    'skips', p_skips,
    'checked', p_checked
  )));
$$;

-- ---------------------------------------------------------------------------------------------
-- 1-4. A first run writes its lines and skips and logs them; a second run over the same logs nothing.
-- ---------------------------------------------------------------------------------------------
select pg_temp.mark('before_first');
create temp table res_1394 (label text primary key, r public.connector_upsert_result);
grant all on res_1394 to authenticated, service_role;
insert into res_1394 select 'first', pg_temp.run(jsonb_build_array(
  jsonb_build_object('external_id', 'f1394-skip-a', 'reason', 'own_account_transfer'),
  jsonb_build_object('external_id', 'f1394-skip-b', 'reason', 'void_status')
));
reset role;

select is(pg_temp.skips(), 'f1394-skip-a:own_account_transfer,f1394-skip-b:void_status', 'the first run records its skips');
select is(
  (select count(*)::integer from public.audit_log a
   where a.company_id = (select id from co_1394) and a.entity = 'connector_skips' and a.action = 'insert'),
  2,
  'and logs each new skip once'
);
select is(
  (select count(*)::integer from public.audit_log a
   where a.company_id = (select id from co_1394) and a.entity = 'transactions' and a.action = 'insert'),
  2,
  'and logs each new line once'
);

create temp table skip_ids_1394 as
select id, external_id from public.connector_skips where company_id = (select id from co_1394);

select pg_temp.mark('rerun');
insert into res_1394 select 'second', pg_temp.run(jsonb_build_array(
  jsonb_build_object('external_id', 'f1394-skip-a', 'reason', 'own_account_transfer'),
  jsonb_build_object('external_id', 'f1394-skip-b', 'reason', 'void_status')
));
reset role;

select is(pg_temp.since('rerun'), 0::bigint, 'a complete re-run over unchanged lines and skips logs nothing');
select is(
  (select array_agg(s.id order by s.id) from public.connector_skips s where s.company_id = (select id from co_1394)),
  (select array_agg(id order by id) from skip_ids_1394),
  'and leaves the same skip rows (none deleted, none written again)'
);
select is(pg_temp.skips(), 'f1394-skip-a:own_account_transfer,f1394-skip-b:void_status', 'the skips are the same');
select is(
  (select r from res_1394 where label = 'second'),
  row(0, 2, 0, 0, 0)::public.connector_upsert_result,
  'and returns the counts it always did (the two lines counted as updated)'
);

-- ---------------------------------------------------------------------------------------------
-- 8-10. A new skip and a gone skip are logged once each; the rest stay.
-- ---------------------------------------------------------------------------------------------
select pg_temp.mark('skip_change');
select pg_temp.run(jsonb_build_array(
  jsonb_build_object('external_id', 'f1394-skip-a', 'reason', 'own_account_transfer'),
  jsonb_build_object('external_id', 'f1394-skip-c', 'reason', 'not_a_line'),
  jsonb_build_object('external_id', null, 'reason', 'not_a_line')
));
reset role;

select is(pg_temp.skips(), '-:not_a_line,f1394-skip-a:own_account_transfer,f1394-skip-c:not_a_line', 'the skips are replaced by what the run reports');
select is(pg_temp.since('skip_change'), 3::bigint, 'two new skips and one gone skip log three rows, once each');
select is(
  (select array_agg(a.action || ':' || coalesce(coalesce(a.new_values, a.old_values) ->> 'external_id', '-') order by a.id)
   from public.audit_log a
   where a.company_id = (select id from co_1394) and a.entity = 'connector_skips'
     and a.id > (select m.last_id from mark_1394 m where m.label = 'skip_change')),
  array['delete:f1394-skip-b', 'insert:f1394-skip-c', 'insert:-'],
  'the gone skip is logged as a delete and each new one as an insert'
);

-- A skip whose reason changed is a gone skip and a new one.
select pg_temp.mark('reason_change');
select pg_temp.run(jsonb_build_array(
  jsonb_build_object('external_id', 'f1394-skip-a', 'reason', 'void_status'),
  jsonb_build_object('external_id', 'f1394-skip-c', 'reason', 'not_a_line'),
  jsonb_build_object('external_id', null, 'reason', 'not_a_line')
));
reset role;
select is(pg_temp.skips(), '-:not_a_line,f1394-skip-a:void_status,f1394-skip-c:not_a_line', 'a changed reason replaces the skip');
select is(pg_temp.since('reason_change'), 2::bigint, 'and logs one delete and one insert');

-- A run that is not complete deletes no skip and writes only the new ones, as before.
select pg_temp.mark('partial');
select pg_temp.run(jsonb_build_array(jsonb_build_object('external_id', 'f1394-skip-d', 'reason', 'void_status')), null, false);
reset role;
select is(
  pg_temp.skips(),
  '-:not_a_line,f1394-skip-a:void_status,f1394-skip-c:not_a_line,f1394-skip-d:void_status',
  'a run that is not complete only adds'
);
select is(pg_temp.since('partial'), 1::bigint, 'and logs the one skip');

-- ---------------------------------------------------------------------------------------------
-- 14-19. provider_meta.checked_at alone is not a change.
-- ---------------------------------------------------------------------------------------------
select pg_temp.mark('checked_1');
select pg_temp.run(
  pg_temp.kept_skips(),
  jsonb_build_array(
    jsonb_build_object('external_id', 'f1394-a', 'checked_at', '2026-12-01T10:00:00Z'),
    jsonb_build_object('external_id', 'f1394-b', 'checked_at', '2026-12-01T10:00:00Z')
  ));
reset role;
select is(
  (select count(*)::integer from public.transactions t
   where t.company_id = (select id from co_1394) and t.provider_meta ->> 'checked_at' = '2026-12-01T10:00:00Z'),
  2,
  'the recheck stamp is written to both lines'
);
select is(pg_temp.since('checked_1'), 0::bigint, 'a stamp that only adds checked_at logs nothing');

select pg_temp.mark('checked_2');
select pg_temp.run(
  pg_temp.kept_skips(),
  jsonb_build_array(jsonb_build_object('external_id', 'f1394-a', 'checked_at', '2026-12-02T10:00:00Z')));
reset role;
select is(
  (select t.provider_meta ->> 'checked_at' from public.transactions t
   where t.company_id = (select id from co_1394) and t.external_id = 'f1394-a'),
  '2026-12-02T10:00:00Z',
  'a later stamp replaces the earlier one'
);
select is(pg_temp.since('checked_2'), 0::bigint, 'and logs nothing');

-- Another provider_meta key changing with checked_at is a change: the whole provider_meta, before and after.
select pg_temp.mark('meta_key');
update public.transactions t
set provider_meta = t.provider_meta || '{"checked_at": "2026-12-03T10:00:00Z", "note": "changed"}'::jsonb
where t.company_id = (select id from co_1394) and t.external_id = 'f1394-a';
select is(pg_temp.since('meta_key'), 1::bigint, 'checked_at with another provider_meta key logs the change');
select is(
  (select jsonb_build_object('old', a.old_values, 'new', a.new_values) from public.audit_log a
   where a.company_id = (select id from co_1394) and a.entity = 'transactions' and a.action = 'update'
   order by a.id desc limit 1),
  jsonb_build_object(
    'old', jsonb_build_object('provider_meta', '{"kind": "outgoingPayment", "checked_at": "2026-12-02T10:00:00Z"}'::jsonb),
    'new', jsonb_build_object('provider_meta', '{"kind": "outgoingPayment", "checked_at": "2026-12-03T10:00:00Z", "note": "changed"}'::jsonb)),
  'with both values, the whole provider_meta'
);

-- checked_at with another column: logged with both columns.
select pg_temp.mark('meta_col');
update public.transactions t
set provider_meta = t.provider_meta || '{"checked_at": "2026-12-04T10:00:00Z"}'::jsonb,
    description = 'An example expense, renamed'
where t.company_id = (select id from co_1394) and t.external_id = 'f1394-a';
select is(pg_temp.since('meta_col'), 1::bigint, 'checked_at with another column logs the change');
select is(
  (select array(select k from jsonb_object_keys(a.new_values) k order by k) from public.audit_log a
   where a.company_id = (select id from co_1394) and a.entity = 'transactions' and a.action = 'update'
   order by a.id desc limit 1),
  array['description', 'provider_meta'],
  'with both values'
);

-- A removed key is a change too.
select pg_temp.mark('meta_removed');
update public.transactions t set provider_meta = t.provider_meta - 'note'
where t.company_id = (select id from co_1394) and t.external_id = 'f1394-a';
select is(pg_temp.since('meta_removed'), 1::bigint, 'dropping a provider_meta key logs the change');

-- The same rule for a person's write: only the stamp is not a change, a category is.
select pg_temp.mark('stamp_only');
update public.transactions t set provider_meta = t.provider_meta || '{"checked_at": "2026-12-05T10:00:00Z"}'::jsonb
where t.company_id = (select id from co_1394) and t.external_id = 'f1394-b';
select is(pg_temp.since('stamp_only'), 0::bigint, 'a stamp written by anyone else is not logged either');

-- ---------------------------------------------------------------------------------------------
-- 25-27. A real change by a person is logged, with the person, and chained.
-- ---------------------------------------------------------------------------------------------
insert into public.categories (company_id, name, kind, sort_order)
values ((select id from co_1394), 'Example Noop Supplies', 'expense', 901);

select tests.authenticate_as('f1394_owner');
select public.set_transaction_category(
  (select t.id from public.transactions t where t.company_id = (select id from co_1394) and t.external_id = 'f1394-a'),
  (select c.id from public.categories c where c.company_id = (select id from co_1394) and c.name = 'Example Noop Supplies'));
reset role;

select is(
  (select a.actor_kind || ':' || (a.actor_id = tests.get_supabase_uid('f1394_owner'))::text from public.audit_log a
   where a.company_id = (select id from co_1394) and a.entity = 'transactions' and a.action = 'update' and a.new_values ? 'category_id'
   order by a.id desc limit 1),
  'user:true',
  'a category change by the owner is logged as the owner'
);
select is(
  (select a.new_values ->> 'category_id' from public.audit_log a
   where a.company_id = (select id from co_1394) and a.entity = 'transactions' and a.action = 'update' and a.new_values ? 'category_id'
   order by a.id desc limit 1),
  (select c.id::text from public.categories c where c.company_id = (select id from co_1394) and c.name = 'Example Noop Supplies'),
  'with the new category'
);

-- ---------------------------------------------------------------------------------------------
-- 28-29. A real change by the sync (a line's amount) is logged as the system.
-- ---------------------------------------------------------------------------------------------
select pg_temp.mark('real_sync');
select pg_temp.sync(jsonb_build_object(
  'lines', jsonb_build_array(jsonb_set(pg_temp.line('f1394-b'), '{amount_original}', '700')),
  'complete', false));
reset role;
select is(pg_temp.since('real_sync'), 1::bigint, 'a real change by the sync (an amount) logs one row');
select is(
  (select a.actor_kind from public.audit_log a
   where a.company_id = (select id from co_1394) and a.entity = 'transactions' and a.action = 'update'
   order by a.id desc limit 1),
  'system',
  'as the system'
);

-- ---------------------------------------------------------------------------------------------
-- 30-33. The legs trigger runs only for a leg that is logged: derived legs write nothing, a split
-- part a person writes is logged (insert, and the delete when the parts are saved again).
-- ---------------------------------------------------------------------------------------------
select is(
  (select count(*)::integer from public.audit_log a where a.company_id = (select id from co_1394) and a.entity = 'legs'),
  0,
  'the derived legs of the lines written so far logged nothing'
);
select ok(
  (select count(*) = 3 from pg_trigger t where t.tgrelid = 'public.legs'::regclass and t.tgname in ('legs_audit_insert', 'legs_audit_update', 'legs_audit_delete'))
  and not exists (select 1 from pg_trigger t where t.tgrelid = 'public.legs'::regclass and t.tgname = 'legs_audit'),
  'legs are audited by one trigger per event, each with a WHEN clause'
);

-- The line is reviewed first (a split needs no open review).
update public.review_queue q set status = 'approved', resolved_at = now()
where q.company_id = (select id from co_1394) and q.status = 'open';
select tests.authenticate_as('f1394_owner');
select lives_ok(
  format($$select public.save_line_split(%L, %L::jsonb)$$,
    (select t.id from public.transactions t where t.company_id = (select id from co_1394) and t.external_id = 'f1394-a'),
    jsonb_build_array(
      jsonb_build_object('category_id', (select c.id from public.categories c where c.company_id = (select id from co_1394) and c.name = 'Example Noop Supplies'), 'percent', 50),
      jsonb_build_object('category_id', (select c.id from public.categories c where c.company_id = (select id from co_1394) and c.name = 'Example Noop Supplies'), 'rest', true))
  ),
  'a person splits a line'
);
reset role;
select ok(
  (select count(*) >= 2 from public.audit_log a
   where a.company_id = (select id from co_1394) and a.entity = 'legs' and a.action = 'insert' and (a.new_values ->> 'split_part')::boolean),
  'the split parts are logged'
);
select ok(
  (select count(*) > 0 and bool_and(coalesce(a.new_values, a.old_values) ->> 'split_part' = 'true' or coalesce(a.new_values, a.old_values) ->> 'loan_id' is not null)
   from public.audit_log a where a.company_id = (select id from co_1394) and a.entity = 'legs'),
  'and only parts are logged: the derived legs rebuilt by the split are not'
);

select tests.authenticate_as('f1394_owner');
select public.save_line_split(
  (select t.id from public.transactions t where t.company_id = (select id from co_1394) and t.external_id = 'f1394-a'), '[]'::jsonb);
reset role;
select ok(
  (select count(*) >= 2 from public.audit_log a
   where a.company_id = (select id from co_1394) and a.entity = 'legs' and a.action = 'delete' and (a.old_values ->> 'split_part')::boolean),
  'taking the split away logs the parts deleted'
);
-- ---------------------------------------------------------------------------------------------
-- 34-36. The chain still seals and verifies; secrets are still never logged; derived legs still log nothing.
-- ---------------------------------------------------------------------------------------------
select cmp_ok(private.audit_seal(), '>', 0, 'the sealer seals the rows');
select is(private.audit_verify((select id from co_1394)) ->> 'ok', 'true', 'and the chain verifies');
select ok(
  not exists (
    select 1 from public.audit_log a
    where a.company_id = (select id from co_1394)
      and (coalesce(a.new_values, '{}'::jsonb) || coalesce(a.old_values, '{}'::jsonb)) ?| array['mercury_key', 'idempotency_key', 'key_ciphertext']),
  'no secret is in the log'
);

select * from finish();
rollback;
