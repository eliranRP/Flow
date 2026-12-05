<a id="flow-872"></a>
# FLOW-872 · Recurring undo: a repeated yes keeps the first one's time, and the app's undo of a switch is one call
- **Type:** SMALL CYCLE (DB + app) · **Status:** in-progress (#1410) · **Source:** the FLOW-865 and FLOW-862 reviews; the weekly security scan, 2026-12-05.
- **Files:** a migration (`20261205101926_flow_872_recurring_undo.sql`), `supabase/migrations.lock`, `supabase/tests/database/flow_872_recurring_undo.test.sql`, `supabase/tests/database/privilege_guards.test.sql`, `supabase/tests/database/cross_company_sweep.test.sql`, `packages/shared/src/database.types.ts`, `app/src/pace-write.ts`, `app/src/screens/transaction-recurring.tsx`, `app/src/screens/recurring-charge-screen.tsx`, their tests, a changelog fragment.

- [x] answer_recurring_handover keeps the time the first yes cleared the new charge's end date (`to_ends_on_prior_at`), so taking a repeated yes back leaves an end date the owner wrote or cleared between the answers.
- [x] set_payment_recurring answers `written_at`; `undo_payment_recurring` is the app's undo of a switch in one call, and puts the cleared end date back only when the owner's word on it is not newer.
- [x] The app's ביטול of a pace pick calls it (pace-write.ts), with vitest coverage.

**Acceptance:** the pgTAP and vitest tests fail on main and pass with the change.
