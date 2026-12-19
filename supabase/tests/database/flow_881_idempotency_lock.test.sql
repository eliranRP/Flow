-- FLOW-881: private.mcp_idempotency_lookup takes its lock in a namespace of its own (the two-int form, namespace 881),
-- so a caller's idempotency key shares a lock with no other purpose: the single-key locks (the audit seal, the
-- company and invite locks, the reconcile locks) are a separate key space. Invented ids.

begin;

select plan(9);

create or replace function pg_temp.advisory()
returns table (classid oid, objid oid, objsubid smallint)
language sql
as $$
  select l.classid, l.objid, l.objsubid from pg_locks l
  where l.locktype = 'advisory' and l.pid = pg_backend_pid();
$$;

select is((select count(*)::integer from pg_temp.advisory()), 0, 'no advisory lock before the lookup');

select is(
  private.mcp_idempotency_lookup('00000000-0000-4000-8000-000000000881', 'example-key-881', 'hash')->>'state',
  'proceed', 'a new key proceeds');

select is(
  (select array_agg(array[a.classid::bigint, a.objid::bigint, a.objsubid::bigint]) from pg_temp.advisory() a),
  array[array[881::bigint,
    (hashtext('00000000-0000-4000-8000-000000000881:example-key-881')::bigint & 4294967295),
    2::bigint]],
  'the lookup holds one two-int lock: namespace 881, the key''s hash'
);
select is(
  (select count(*)::integer from pg_temp.advisory() a where a.objsubid = 1),
  0, 'and no single-key lock, the key space the other purposes use');

-- The namespaced lock still serializes one token and key: a stored answer replays, a different
-- request hash is a conflict, and another token with the same key proceeds on its own.
select tests.create_supabase_user('f881_owner', 'f881-owner@example.com');
select tests.fixture_company('f881_owner', 'Example Idempotency Co');
select public.store_mcp_credential(tests.get_supabase_uid('f881_owner'), 'hash-f881-write-0001',
  array['read','write'], now() + interval '90 days', 'pepper-1');
select public.store_mcp_credential(tests.get_supabase_uid('f881_owner'), 'hash-f881-write-0002',
  array['read','write'], now() + interval '90 days', 'pepper-1');

create temp table f881 (label text primary key, id uuid);
insert into f881 (label, id)
select 't1', id from private.mcp_credentials where token_hash = 'hash-f881-write-0001';
insert into f881 (label, id)
select 't2', id from private.mcp_credentials where token_hash = 'hash-f881-write-0002';

select is(
  private.mcp_idempotency_lookup((select id from f881 where label = 't1'), 'example-key-881', 'hash-a')->>'state',
  'proceed', 'the owner''s token proceeds on a new key');
select private.mcp_idempotency_store((select id from f881 where label = 't1'), 'example-key-881', 'hash-a',
  '{"ok":true}'::jsonb);
select is(
  private.mcp_idempotency_lookup((select id from f881 where label = 't1'), 'example-key-881', 'hash-a'),
  '{"state":"replay","response":{"ok":true}}'::jsonb,
  'the same key and hash replay the stored answer');
select is(
  private.mcp_idempotency_lookup((select id from f881 where label = 't1'), 'example-key-881', 'hash-b')->>'state',
  'conflict', 'the same key with another hash is a conflict');
select is(
  private.mcp_idempotency_lookup((select id from f881 where label = 't2'), 'example-key-881', 'hash-a')->>'state',
  'proceed', 'another token with the same key proceeds on its own');
select ok(
  exists (
    select 1 from pg_temp.advisory() a
    where a.objsubid = 2 and a.classid = 881
      and a.objid = (hashtext((select id from f881 where label = 't2')::text || ':example-key-881')::bigint & 4294967295)
  ),
  'the later lookup still holds a namespaced lock for that token and key');

select * from finish();

rollback;
