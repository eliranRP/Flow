-- FLOW-881: private.mcp_idempotency_lookup takes its lock in a namespace of its own (the two-int form, namespace 881),
-- so a caller's idempotency key shares a lock with no other purpose: the single-key locks (the audit seal, the
-- company and invite locks, the reconcile locks) are a separate key space. Invented ids.

begin;

select plan(4);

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

select * from finish();

rollback;
