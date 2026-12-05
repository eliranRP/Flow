<a id="flow-870"></a>
# FLOW-870 · Reconciliation, depreciation and loan review: caps, a date floor, the lock's columns, per-account order
- **Type:** SMALL CYCLE (MCP + DB) · **Status:** in-progress (#1408) · **Source:** the weekly security scan, 2026-12-05.
- **Files:** a migration (`*_flow_870_reconcile_depreciation.sql`), `supabase/migrations.lock`, `supabase/tests/database/flow_870_reconcile_depreciation.test.sql`, `flow_870_reconcile_lock.test.sql`, `supabase/functions/flow-mcp/tools_depreciation.ts`, `tools_depreciation_specs.ts`, `tools_reconcile_specs.ts`, `tools_export_ledger.ts` and their tests, `docs/mcp/TOOLS.md`, a changelog fragment.

- [x] get_reconciliation returns at most 2000 lines, with `lines_truncated`.
- [x] A fixed asset is placed in service on or after 1950-01-01 (the tool and the database).
- [x] The reconciled-line lock also holds the line's doc_date and its bank account, as decision 0276 says.
- [x] The reconciliation writes of one bank account run one at a time.
- [x] Confirming a loan's flagged payments holds the loan's lines while it reads and clears them.
- [x] The ledger export's line limit counts the journal's legs. (list_fixed_assets' cost moved to [FLOW-873](FLOW-873.md).)

**Acceptance:** each item has a test that fails on main and passes with the change.
