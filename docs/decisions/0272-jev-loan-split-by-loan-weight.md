# Jev's loan split is gated on its weight on the loan categories together, and the exact amount

**Date:** 2026-12-02
**Status:** Accepted (owner, 2026-12-02, on a review card for a servicer's monthly payment that arrived unsplit: "Why when a new mortgage transaction happen Jev doesn't know to split it based on the piti? Can you plan and fix that")
**Amends:** [0254](0254-jev-loan-split.md)

## Context

[0254](0254-jev-loan-split.md) splits a loan payment onto its loan only when Jev's one category for the line is a loan category at or above the company's threshold. Jev answers one category per line, so a payment it is sure is a loan payment can still fall short: on a recurring mortgage payment it put 0.67 on principal, 0.11 on interest and 0.19 on a property-management category. Its pick, principal, was 0.66, under the 0.9 threshold, so the job never looked for the loan, although the line was the loan's scheduled payment to the cent and the loan had no payment that month. The line waited in לאישור as one principal guess, with no interest, escrow or principal split.

Which part of the payment is interest, escrow or principal is not Jev's question: the schedule answers it. Jev's question is only whether the line is a loan payment, and the probability it gives to that is its weight on all the loan categories together.

## Decision

**The evidence is the loan categories together.** `loanPaymentEvidence` adds up Jev's probabilities on every category with a `loan_part` (interest, escrow, principal, fees), at most 1. When Jev gives no probabilities, it is the confidence of its pick if that pick is a loan category, else 0.

**The bar is one half** (`LOAN_EVIDENCE_FLOOR`), whatever the threshold (`set_company_integration` takes 0.5 to 1, so it is never above the threshold): Jev reads the line as a loan payment more than as anything else. Above that, the job looks for the loan exactly as in [0254](0254-jev-loan-split.md): one open scheduled loan in the line's currency, with a balance, that takes a payment on that date, whose monthly payment or last attached payment equals the line to the cent, and with no payment attached in the line's month. None or more than one writes nothing. The exact match is what lets the bar sit below the threshold: an amount that is one loan's own payment is stronger evidence than the model's confidence.

**Everything else stays.** Auto mode only; an expense the owner has not set; `jev_prefill_loan`'s gates and checks; the schedule's split; the audit row and the undo. `jev_prefills.confidence` of a loan fill records the evidence, so it can be above the suggestion's own confidence for the same line; nothing bands or counts that column by value. A category with a `loan_part` is still never filled on a whole line, and a project or a plain category is still filled only at or above the threshold.

## Alternatives rejected

- Lowering the threshold for every fill: plain categories and projects have no exact amount to check against.
- Splitting every line whose amount equals a loan's payment, whatever Jev says: an unrelated payment of the same amount would be split; Jev's weight on the loan categories is the check that the line is a loan payment.
- Asking Jev for a loan-payment yes or no as its own question: the category probabilities already carry it, at no extra call.

## Consequences

- A recurring mortgage payment in auto mode arrives in לאישור already split even when Jev hesitated between the loan's parts.
- Lines already tagged are not re-tagged by this change; the owner splits them with the match sheet or MCP `attach_loan_payment`.
