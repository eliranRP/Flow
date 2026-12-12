<a id="flow-881"></a>
# FLOW-881 · The MCP idempotency lock takes a namespace of its own
- **Type:** SMALL CYCLE (DB) · **Status:** claimed (security, 2026-12-12, flow-881-idempotency-lock-namespace) · **Source:** the weekly security scan, 2026-12-12.
- **Files:** a migration (`20261205121500_flow_881_idempotency_lock_namespace.sql`), `supabase/migrations.lock`, `supabase/tests/database/flow_881_idempotency_lock.test.sql`, a changelog fragment.

- [x] `private.mcp_idempotency_lookup` locks with the two-int form, `pg_advisory_xact_lock(881, hashtext(token:key))`, apart from the single-key advisory locks every other purpose takes.

**Acceptance:** the pgTAP file fails on main (a single-key lock) and passes with the migration; `mcp_cycle3a` and `mcp_undo_race` still pass.
