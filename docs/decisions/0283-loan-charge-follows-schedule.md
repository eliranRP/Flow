# A loan's recurring charge expects the schedule's payment; Home shows a split loan payment as one row; the amount-changed card

**Date:** 2026-12-12
**Status:** Accepted (FLOW-1437, FLOW-1438, FLOW-1439; the owner's feature request of 2026-12-09). Follows [0281](0281-loan-escrow-from-a-date.md) and [0282](0282-recurring-loan-identity.md).

## Context

[0282](0282-recurring-loan-identity.md) made a loan payment count for its loan's recurring charge under any payee, and listed this month's payments off their usual amount (`recurring_amount_changes`). Three gaps were left: the charge kept its own usual amount (a median of its months) beside the loan's payment, so after an escrow change it stayed wrong for months; Home showed a payment split into interest, principal and escrow as three rows; and the app had no card for a changed amount.

## Decision

1. **The schedule sets a loan charge's amount (FLOW-1439).** A monthly recurring expense charge whose lines in the latest month with a loan part pay one open loan (in the charge's currency) expects, for a month, that loan's schedule payment due in that month (`loan_schedule_rows.payment_minor`: principal and interest plus the escrow in force, [0281](0281-loan-escrow-from-a-date.md)), unless the owner set the charge's usual amount ([0189](0189-recurring-split-parts-usual-amount.md)), which still wins. A month with no schedule row, a closed loan, a charge that pays two loans that month (one servicer for both), or a charge that is not monthly keeps the computed median. The amount's source stays `computed`. Every reader of `private.recurring_charges` follows: the schedule, the forecasts, and `recurring_amount_changes`, which now measures a loan payment against the schedule, so a dated escrow change stops the alert from that month.
2. **One row for a split payment (FLOW-1438).** Home's month list merges the parts of one bank line (the same transaction, side and recurring state) into one row at the line's full amount, in the place of its first part; the transaction page keeps the parts.
3. **The amount-changed card (FLOW-1437).** Home shows "הסכום של X השתנה" (or "N סכומים קבועים השתנו") for `recurring_amount_changes` rows the 20% change card does not already show; it opens סכומים שהשתנו (`/recurring/amounts`): each payment's amount, the usual one, the difference and, for a loan payment, the part that explains it. Three answers, each with ביטול:
   - **עדכון מהחודש.** A loan payment explained by escrow dates the new escrow on the loan from the month's 1st (`save_loan_payment_change`; an escrow change the owner already dated that day is changed, and ביטול writes it back; otherwise ביטול deletes the new one), and the charge then expects the new payment by point 1. Any other payment takes this month's amount as the charge's usual amount (`set_payment_amount`; ביטול writes the amount before back).
   - **חד-פעמי** and **התעלמות** set the alert aside (`dismiss_recurring_alert('change', payment)`, as the 20% card's X); next month is measured against the usual amount again.

## Alternatives rejected

- **Write the owner's usual amount for a loan's escrow change too.** It would freeze the amount again at the next escrow change; the schedule already knows it.
- **A new `loan` amount source.** It would change the shared schema and the MCP tool's documented values for no behaviour the owner sees; `computed` already means "not typed by the owner".
- **Merge the parts on the server.** Home's lines already carry the line id; merging in the app keeps `cash_month_lines` the same for its other readers.

## Consequences

- A loan charge whose owner typed a usual amount keeps it after an escrow change; עדכון מהחודש dates the escrow but the typed amount still wins until the owner clears it on the charge's page.
- A servicer paid for two loans keeps one charge at its median; the amount card measures it against that.
- A loan's page refreshes the recurring reads after a write, since its terms and escrow set the charge's amount.
