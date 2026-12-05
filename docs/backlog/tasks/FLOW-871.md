<a id="flow-871"></a>
# FLOW-871 · get_breakdown_lines: a hard cap on the read with no limit
- **Type:** SMALL CYCLE (DB) · **Status:** claimed (security, 2026-12-05, flow-871-breakdown-cap) · **Source:** the weekly security scan, 2026-12-05.
- **Files:** a migration (`*_flow_871_breakdown_lines_cap.sql`), `supabase/migrations.lock`, `supabase/tests/database/flow_871_breakdown_lines_cap.test.sql`, a changelog fragment.

- [ ] A read with a limit stays capped at 200 rows a page, as before.
- [ ] The no-key read with no limit (FLOW-1211) returns at most 5000 rows; past that it says `has_more`, and the app reads the direction in pages of 200, as it already does for an older function.

**Acceptance:** the pgTAP test fails on main (more than 5000 rows, has_more false) and passes with the migration.
