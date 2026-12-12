import type { RecurringAmountChange } from "@flow/shared";

/**
 * FLOW-1437: two amount changes for the story and the tests (invented names, agorot). A mortgage whose escrow went up
 * after the servicer's analysis (₪2,235.77 for ₪1,988.07), and a water bill 6% up that pays no loan.
 */
export const SAMPLE_AMOUNT_CHANGES: RecurringAmountChange[] = [
  {
    direction: "expense",
    party_id: "s-harbor",
    party_name: "Harbor Servicing",
    currency: "ILS",
    project_id: "p-elm",
    project_name: "Elm House",
    transaction_id: "t-harbor-12",
    doc_date: "2026-12-08",
    amount_minor: -223_577n,
    typical_amount_minor: -198_807n,
    difference_minor: 24_770n,
    change_percent: 12,
    suggested_usual_minor: 223_577n,
    loan_id: "l-elm",
    loan_name: "Elm mortgage",
    changed_part: "escrow",
    components: [
      { part: "escrow", amount_minor: 81_226n, previous_minor: 56_456n, scheduled_minor: 56_456n },
      { part: "interest", amount_minor: 80_000n, previous_minor: 80_000n, scheduled_minor: 80_000n },
      { part: "principal", amount_minor: 62_351n, previous_minor: 62_351n, scheduled_minor: 62_351n },
    ],
  },
  {
    direction: "expense",
    party_id: "s-bayside",
    party_name: "Bayside Water",
    currency: "ILS",
    project_id: null,
    project_name: null,
    transaction_id: "t-bayside-12",
    doc_date: "2026-12-03",
    amount_minor: -15_900n,
    typical_amount_minor: -15_000n,
    difference_minor: 900n,
    change_percent: 6,
    suggested_usual_minor: 15_900n,
    loan_id: null,
    loan_name: null,
    changed_part: null,
    components: [],
  },
];
