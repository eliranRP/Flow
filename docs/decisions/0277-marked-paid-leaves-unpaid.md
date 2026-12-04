# An invoice marked paid by hand leaves the open invoices list

**Date:** 2026-12-04
**Status:** Accepted (owner, 2026-12-04: option 3 for FLOW-1403, "drop them on the server")
**Amends:** [0133](0133-invoice-paid-marks.md)

Amends [0133](0133-invoice-paid-marks.md): a marked row no longer stays listed.

## Context

0133 kept a document the owner marked paid in `list_unpaid` until the SUMIT sync brought its receipt and closed it. SUMIT was removed ([0273](0273-remove-sumit.md), FLOW-1384), so nothing closes a marked invoice any more: it stayed under "חשבוניות פתוחות" for good, and a list of only marked rows showed "0 חשבוניות" instead of "הכל שולם" (FLOW-1403).

## Decision

The owner's option 3, 2026-12-04:

- `list_unpaid` leaves out a document with a mark in `invoice_paid_marks`.
- `marked_paid_at` stays in each row, always null, so the answer's shape does not change for its readers.
- `get_dashboard`'s `has_open_imported_invoices` (FLOW-1392) ignores marked rows: a company whose only open rows are marked gets no key.
- The month forecast, which reads `list_unpaid`, no longer counts a marked invoice as money still to come in.
- The mark itself is unchanged. In the app, the mark's toast offers ביטול, which clears it and lists the invoice again; MCP `set_invoice_paid` with `paid: false` clears it too (and its undo puts a mark back or takes it away, as before).

## Alternatives rejected

- Option 1 in FLOW-1403: marked rows leave the main list, and a line "N סומנו כשולם ידנית" opens them. A second list to keep for rows the owner already called paid.
- Option 2 in FLOW-1403: keep them in a "סומנו ידנית" group below, with the count, total and "הכל שולם" going by open rows. The list would still carry paid invoices for good.

## Consequences

- The row's ביטול button and the invoice page's "ביטול הסימון" are gone; the toast's ביטול is the way back in the app. The "סומן כשולם ידנית" line is gone with them.
- With every invoice marked, Unpaid shows "הכל שולם", and Home skips the `list_unpaid` read.
- MCP `list_unpaid` keeps `marked_paid_at` (null) and `marked_gross_minor` (0) in its output, for its shape.
- 0133's "no figure moves" still holds for the P&L.
