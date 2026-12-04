# An attention card leaves when its issue is handled

**Date:** 2026-12-04
**Status:** Accepted (owner, 2026-12-04: "a card leaves when its issue is handled", picked for FLOW-1419 in place of the task's plan to move the hide to the item's screen)
**Amends:** [0256](0256-design-v3-composition.md)
**Amended by:** [0280](0280-not-relevant-on-the-server.md): the לא רלוונטי marks are kept on the server, per project and kind, with an MCP tool (FLOW-1422).

Amends [0256](0256-design-v3-composition.md): attention row-cards are no longer hidden per device.

## Context

0256 made the "דורש טיפול" rows 56px row-cards that "can be hidden per device until what they count changes": each card but the review had a ✕, a 4-second "הוסתר" toast with ביטול, a head line "N הוסתרו · הצגה", and with every card hidden a line "אין מה לטפל · הכול נסקר" with הצגת הכול. The hides were kept in `localStorage` (`flow.attention.<screen>`), never on the server. DESIGN-RULES §3.7 (FLOW-913) says a row never pairs a ✕ with a chevron, and the Clean & Lean review (2026-12-04, clean-and-lean § 1 and § 16) flagged the ✕ beside every card's chevron. A hidden card also hid a real issue: the count stayed, on Home and on the screen it opened.

## Decision

The owner's rule, 2026-12-04: **a card leaves when its issue is handled.**

- No attention card has a ✕, on any screen (Home, the project page, the investment page, קבועים, Loans, the P&L). Nothing hides a card: there is no "הוסתר" toast, no "N הוסתרו · הצגה" line and no "הצגת הכול" line. With no rows the section is not drawn.
- The stored hides go. The app no longer reads or writes `flow.attention.*`; keys already on a device are left inert. The loan page's check card loses הפרטים נכונים, which only hid that card on the device (the loans list kept its card): its עריכה opens the first payment that waits, and the card leaves once each is checked and saved.
- Every kind of card already leaves when its issue is handled on the screen it opens (the table in the [design log](../design/log/2026-12-04-flow-1419.md)). Two kinds have no fix when the owner does not want one, and only these get a quiet **לא רלוונטי**:
  - a renovation's ARV (the "חסר ARV" card, and "ARV מבוסס על הערכה שלכם", which shows for as long as an ARV is typed): on the ARV sheet the card opens;
  - a project with no budget (the dashed "אין תקציב לפרויקט" card, which had a ✕ of its own): in that card, beside הוספת תקציב.
- לא רלוונטי is a quiet text action (a secondary-colour link), never a filled button, and never on the card itself. Choosing it removes the card for that item for good, with a "סומן כלא רלוונטי" toast whose ביטול takes it back. The item's screen brings it back too: the same quiet row then reads "ARV · לא רלוונטי" or "תקציב · לא רלוונטי" with ביטול.
- A mark is stored as the per-item hide of the budget card was: on this device, per project, in `localStorage` (`flow.not-relevant.project:<id>`, the marked items). No server write and no MCP tool, as in 0256.

## Alternatives rejected

- **Move the hide to each item's screen** (the task's plan: a ⋯ item or a quiet row per kind, with "N הוסתרו · הצגה" kept on the card list). Rejected by the owner: a hidden issue is still an issue, and the count would disagree with the cards.
- **A server flag for לא רלוונטי.** Not needed for two kinds kept on one device, as 0256 kept the hides; it would need a migration, an MCP argument and an undo. A follow-up if the owner wants the mark on every device.
- **לא רלוונטי for every missing investment input** (land, tax bracket, a second value, units). Each has a fix the owner can make on its sheet; the list is kept to the kinds with none.

## Consequences

- DESIGN-RULES §3.7 keeps FLOW-913 as written; the attention cards now follow it.
- 0256's "attention row-cards hidden per device" and "Dismissals are client-only" no longer apply to the cards; the per-device store applies to the לא רלוונטי marks only.
- The recurring alerts' own close (the charge page's סגירה, `recurring_dismissals`, decision 0175) is unchanged: it is how a late bill or a changed charge is handled, and its card then leaves.
- A budget card a device hid before this shows once more, with its לא רלוונטי.
- A server "the details are correct" for a loan's flagged payments (`clear_loan_split_review` is revoked from the app) would let the check card offer הפרטים נכונים again as a real fix; a follow-up for the owner. Done in FLOW-1423 (owner's pick, 2026-12-04): `confirm_loan_split_review` clears the loan's flagged payments on the server after a confirm sheet, so the card leaves on every device ([design log](../design/log/2026-12-04-flow-1423.md)).
