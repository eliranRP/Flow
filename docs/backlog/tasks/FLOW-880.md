<a id="flow-880"></a>
# FLOW-880 · FLOW-876 review nits: the lock test waits for a state, one unconditional assertion
- **Type:** BACKLOG NIT · **Status:** ready · **Source:** the review of FLOW-876, 2026-12-12.
- **Files:** `supabase/tests/database/flow_876_loan_payment_lock.test.sql`, `supabase/functions/flow-mcp/tools_loan_payment_test.ts`.

- [ ] The lock test waits until session a is waiting on the loan's lock (`pg_stat_activity.wait_event_type = 'Lock'` for its backend) instead of a fixed `pg_sleep(0.3)`.
- [ ] The conflict test in `tools_loan_payment_test.ts` asserts `structuredContent.ok === false` before it reads the error code, instead of reading it only when it is.

**Acceptance:** both tests still pass, and fail when the guard they cover is removed.
