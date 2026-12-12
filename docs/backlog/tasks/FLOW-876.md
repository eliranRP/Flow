<a id="flow-876"></a>
# FLOW-876 · Loan payment changes: one lock order, undo order, the payment check under the lock, caps
- **Type:** SMALL CYCLE (MCP + DB) · **Status:** claimed (security, 2026-12-12, flow-876-loan-payment-hardening) · **Source:** the weekly security scan, 2026-12-12.
- **Files:** a migration (`*_flow_876_loan_payment_hardening.sql`), `supabase/migrations.lock`, `supabase/tests/database/flow_876_loan_payment_hardening.test.sql`, `flow_876_loan_payment_lock.test.sql`, `supabase/functions/flow-mcp/tools_loan_payment.ts`, `tools.ts`, `tools_recurring_reads.ts` and their tests, `docs/mcp/TOOLS.md`, a changelog fragment.

- [ ] The app's save and delete of a payment change lock the loan before the change, as the MCP write does.
- [ ] The undo of a set_loan_payment write refuses (conflict) while a later write on the same loan and date is not undone.
- [ ] set_loan_payment checks the principal and interest it read against the stored schedule under the loan's lock.
- [ ] Jev's loan fill checks the escrow part against the stored schedule under the loan's lock.
- [ ] A loan takes at most 120 payment changes; list_recurring_amount_changes returns at most 500 changes, with `has_more`.

**Acceptance:** the two pgTAP files fail on main and pass with the migration; the flow-mcp tests pass.
