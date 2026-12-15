<a id="flow-868"></a>
# FLOW-868 · The audit-trail reads answer the owner and editors
- **Type:** SMALL CYCLE (MCP + DB) · **Status:** done (#1405) · **Source:** the weekly security scan, 2026-12-05; the owner's choice the same day.
- **Files:** a migration (`20261205053000_flow_868_audit_reads_writers.sql`), `supabase/migrations.lock`, `supabase/tests/database/flow_868_audit_reads_writers.test.sql`, `supabase/functions/flow-mcp/tools_audit_specs.ts`, `docs/mcp/TOOLS.md`, `docs/decisions/0272-audit-trail.md`, a changelog fragment.

- [x] `mcp_audit_log`, `mcp_record_history`, `mcp_verify_audit_trail` and `mcp_changes_after_close` scope to `private.current_company_id()` (the owner or an editor), as the `audit_log` select policy does. A viewer is refused with `forbidden`.
- [x] The four tools' texts, TOOLS.md and decision 0272 say who reads the trail.

**Acceptance:** the pgTAP test fails on main for the viewer cases and passes with the migration; the owner and an editor still read all four.
