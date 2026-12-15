-- FLOW-881 (the weekly security scan, 2026-12-12): private.mcp_idempotency_lookup takes its lock in a namespace of
-- its own: pg_advisory_xact_lock(881, hashtext(token:key)), the two-int form. The single-key advisory locks (the
-- audit seal, the company, invite and credential locks, the reconcile locks) are a separate key space, so a caller's
-- idempotency key never shares a lock with them. Two keys of one purpose that hash alike only wait on each other.
-- supabase/tests/database/flow_881_idempotency_lock.test.sql checks it.

begin;

set local lock_timeout = '5s';

do $lookup$
declare
  def text := pg_get_functiondef('private.mcp_idempotency_lookup(uuid,text,text)'::regprocedure);
  anchor constant text := $a$  perform pg_advisory_xact_lock(hashtextextended(p_token::text || ':' || p_key, 0));$a$;
begin
  if (length(def) - length(replace(def, anchor, ''))) / length(anchor) <> 1 then
    raise exception 'mcp_idempotency_lookup is not the expected definition';
  end if;
  execute replace(def, anchor, $n$  -- FLOW-881: namespace 881, apart from every single-key advisory lock.
  perform pg_advisory_xact_lock(881, hashtext(p_token::text || ':' || p_key));$n$);
end
$lookup$;

revoke all on function private.mcp_idempotency_lookup(uuid, text, text) from public, anon, authenticated, service_role;

commit;
