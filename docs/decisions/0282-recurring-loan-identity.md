# A loan payment counts as its loan's recurring charge under any payee, and a changed amount is listed

**Date:** 2026-12-09
**Status:** Accepted (FLOW-1436; the owner's feature request of 2026-12-09). Amends [0179](0179-recurring-match.md) for lines split to a loan.

## Context

A mortgage payment went up after the servicer's escrow analysis (the same principal and interest, more escrow). That month the bank also gave the servicer a new, shorter payee name, so the sync made a new supplier. Recurring charges match by party (supplier or customer) and project ([0185](0185-recurring-charge-per-project.md)), so the loan's charge saw no payment and stayed due, and Home listed the payment under the month's one-off lines, one row per loan part.

The amount was not the cause: a charge already takes any amount from its party. Two earlier safeguards missed it: FLOW-430's suggestion of a renamed supplier ([0179](0179-recurring-match.md)) waits until the charge is late, and FLOW-1037's handover ([0255](0255-recurring-handover.md)) needs the amount within 2%. Nothing pointed out that the usual amount itself had changed: the change alert ([0172](0172-recurring-charges.md)) waits for 20%.

## Decision

1. **The loan is the identity.** A posted expense line split to a loan (loan parts; of two loans, the one it pays most) counts for the recurring charge of the loan's payee. A line's own party (after a FLOW-430 "the same" answer) is the loan's payee when the line is the loan's first, or when the owner said so: marked that party recurring ([0188](0188-recurring-switch-per-charge.md)), took a handover to it ([0255](0255-recurring-handover.md)), or answered "not the same" for it ([0179](0179-recurring-match.md)). Any other line keeps the payee of the loan's latest line before it, so a bank's new name for the servicer keeps counting under the loan's charge month after month, and a servicer the owner already moved the loan to stays as it is. `private.loan_line_parties(company)` lists the lines that count for another party. `private.recurring_line_parts` reads them as that party's, so every recurring reader follows (the schedule, the month's lines and Home's groups, arrivals and changes, missing bills, expected months, handovers), and so do `private.payment_party` (the line page's switches, `set_payment_amount`) and `private.recurring_party_lines` (a charge's lines).
2. **Nothing merges.** The line keeps its supplier everywhere else (search, review, reports), only that line counts for the other party, and the new name's lines that pay no loan stay its own. To keep a new payee's loan payments its own, the owner marks it recurring or answers "not the same" (`answer_recurring_match` with `same` false).
3. **A changed amount is listed.** `recurring_amount_changes(p_today)` (MCP `list_recurring_amount_changes`, any member) lists this month's arrivals whose amount differs from the usual by more than 1% or 5 units of the currency, whichever is larger, past a charge's first month ([0189](0189-recurring-split-parts-usual-amount.md)), less the caller's dismissed change alerts. Each gives the difference, the suggested usual amount (this month's), and for a loan payment its parts (interest, principal, escrow, fees) against the loan's previous payment and the schedule, with `changed_part`: the part whose change is at least 90% of the parts' total change. The user decides; updating is the existing `set_line_usual_amount` (no new write), and a one-off needs no write: next month is measured against the usual amount again.

## Alternatives rejected

- **Match by amount tolerance instead of by party.** The charge already ignores the amount; the payee was what broke.
- **Merge the new supplier into the old one, or answer FLOW-430 by itself.** The owner's rule ([0179](0179-recurring-match.md)): a name change never merges by itself, and a new servicer may pay other loans ([0255](0255-recurring-handover.md)). The loan link is per line, not per party.
- **A new write tool for "update" and "one-off".** `set_line_usual_amount` already updates with undo; a one-off leaves nothing to store.

## Consequences

- A loan that moves to a new servicer the owner has not marked keeps counting under the old servicer's charge, so the forecast neither double counts nor drops it; the charge keeps the old name until the owner marks the new one recurring. FLOW-1037's handover question is not raised for such a line, since the charge has arrived.
- On the live data the rule leaves the servicer moves the owner already marked as they are; it re-reads one ended loan whose payee came under two spellings as one charge.
- A loan-linked charge still keeps its own usual amount beside the loan's payment. Taking it from the loan's schedule once escrow changes are dated is [FLOW-1439](../backlog/tasks/FLOW-1439.md) (after [FLOW-1435](../backlog/tasks/FLOW-1435.md)). The app's "amount changed" card is [FLOW-1437](../backlog/tasks/FLOW-1437.md), and Home's one row for a loan payment split into parts is [FLOW-1438](../backlog/tasks/FLOW-1438.md).
