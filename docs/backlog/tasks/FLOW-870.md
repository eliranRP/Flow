<a id="flow-870"></a>
# FLOW-870 · Reconciliation, depreciation and loan review: caps, a date floor, the lock's columns, per-account order
- **Type:** SMALL CYCLE (MCP + DB) · **Status:** claimed (security, 2026-12-05, flow-870-reconcile-depreciation) · **Source:** the weekly security scan, 2026-12-05.
- **Files:** a migration (`*_flow_870_reconcile_depreciation.sql`), `supabase/migrations.lock`, `supabase/tests/database/flow_870_*.test.sql`, `supabase/functions/flow-mcp/tools_depreciation.ts`, `tools_depreciation_specs.ts`, `tools_reconcile_specs.ts`, `tools_export_ledger.ts` and their tests, `docs/mcp/TOOLS.md`, a changelog fragment.

- [ ] get_reconciliation returns at most 2000 lines, with `lines_truncated`.
- [ ] A fixed asset is placed in service on or after 1950-01-01 (the tool and the database).
- [ ] The reconciled-line lock also holds the line's doc_date and its bank account, as decision 0276 says.
- [ ] The reconciliation writes of one bank account run one at a time.
- [ ] Confirming a loan's flagged payments holds the loan's lines while it reads and clears them.
- [ ] list_fixed_assets returns at most 1000 assets, with `has_more`; the ledger export's line limit counts the journal's legs.

**Acceptance:** each item has a test that fails on main and passes with the change.
