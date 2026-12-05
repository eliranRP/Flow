<a id="flow-873"></a>
# FLOW-873 · list_fixed_assets, verify_audit_trail and changed_since: bound their cost
- **Type:** SMALL CYCLE (MCP + DB, perf) · **Status:** ready · **Source:** the weekly security scan, 2026-12-05 (split from FLOW-870).
- **Files:** `private.fa_json` and `public.mcp_list_fixed_assets` (20261201074210_flow_1385_depreciation.sql), `private.audit_verify` (the FLOW-1383 audit trail), their pgTAP tests, `docs/mcp/TOOLS.md`.

- [ ] list_fixed_assets: each asset's JSON costs tens of milliseconds (fa_json reads its rows and the accumulated-depreciation legs), so a long list is slow. Make the per-asset read cheap (one pass over the company's rows and legs), then page the list (a limit and has_more).
- [ ] get_reconciliation's changed_since has no cap (FLOW-870 capped lines[]): cap it as lines[] is, with a flag.
- [ ] verify_audit_trail recomputes the whole chain on every call. Check from a stored, verified checkpoint, or take a range.

**Acceptance:** a company with 1000 assets lists in well under a second in the pgTAP bed; verify_audit_trail's cost does not grow with the whole trail on every call.
