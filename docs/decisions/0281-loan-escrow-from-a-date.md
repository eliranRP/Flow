# A loan's escrow changes from a date

**Date:** 2026-12-09
**Status:** Accepted (FLOW-1435, a Flow MCP agent's request; its Option A)

## Context

A servicer's escrow analysis changes a mortgage's monthly payment from a given month: the escrow moves, principal and interest do not. Flow kept one `escrow_minor` and one `payment_minor` per loan, so `update_loan` changed every schedule row, the months already paid included, and the payments attached since no longer matched their rows. There was no way to say "from December on", nor to see what the payment was before.

## Decision

- A loan has dated escrow changes: `public.loan_payment_changes` (`loan_id`, `effective_date`, `escrow_minor`, `note`), one per loan and date. From a change's date on, a schedule row's escrow is that change's; before the first, the loan's own `escrow_minor`. A demand loan takes none (it has no escrow), and none is dated before the loan's start; the loan's start does not move past a change, and a loan with changes does not become a demand loan (remove them first).
- Principal and interest stay driven by the principal, the rate and the rate rows (0132): a row's payment is its principal and interest plus the escrow in force on its due date. A change does not recast anything. The balloon and the final adjustment, the last row's payment, move with that row's escrow.
- The schedule builder (`packages/shared/src/loan-schedule.ts`, `LoanTerms.escrowChanges`) and its database port (FLOW-1306) apply them after the build, the same way; the shared vectors hold both to it. The stored schedule rebuilds when a change is added, changed or removed.
- Payments already attached keep their saved parts. A new payment's suggested split (the app's match and split sheets, Jev's tagger) uses the escrow due on its line's date.
- The forecasts and the Loans list build what is left of a schedule from the balance (FLOW-427) with one escrow: the one in force on the next due date. A change dated after the next payment counts once its date is the next.
- MCP: `set_loan_payment(loan_id, effective_date, escrow?, payment?, note?)` with the idempotency key, the write rate limit and undo (kind `loan_payment`, the write's id). `payment` alone sets the escrow to the payment less the principal and interest of the first row on or after the date; both must agree. `escrow: null` removes the change on that date. `list_loans` lists `escrow_changes[]` and answers `payment_minor` and `escrow_minor` as of today; `get_project`'s loans carry the changes too.
- App: the loan page has a מסים וביטוח row (the amount in force and since when) and, once there is one, a שינויי מסים וביטוח card. Its sheet asks "מתי השינוי חל?" as the rate sheet does (0132), then the amount, and shows the monthly payment it makes. Saved with an undo toast; a change can be removed.

## Alternatives rejected

- **Dated payments (the payment, not the escrow).** The payment is principal and interest plus escrow; storing it dated would fight the rate rows, which recast principal and interest. The escrow is what the letter changes, and a payment given to the MCP tool is turned into it.
- **Edit `escrow_minor` and re-split the attached payments.** It rewrites the books' past months, which the owner already reconciled.
- **Per-row escrow in the database forecasts.** Their builders take one escrow for what is left (FLOW-1307 and on); passing the escrow due on the next payment covers the common case (one change, effective now) without rewriting them.

## Consequences

- A loan's escrow analysis is one write, and the months before it keep what was paid.
- An escrow change set retroactively moves only the schedule; attached payments keep their parts.
- `set_loan_payment` with a payment alone reads the schedule, then writes the escrow: a rate change saved in between leaves that escrow computed on the rate before. The tool answers the principal and interest it used, so a client can see it.
- The forecasts' months after a future-dated change show the escrow before it until that change's month is the next payment.
