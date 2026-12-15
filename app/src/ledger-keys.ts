/**
 * Every read whose answer the books decide: a bank sync, another device, or an agent
 * can change it. Reads stay fresh for 30 minutes (query-client.ts), so a finished sync
 * (use-sync-settled.ts) and a focus return (books-focus.tsx, decision 0080) refetch all of
 * these on screen and mark the rest stale. ledger-keys.test.ts fails when a read's key is in
 * neither this list nor its short list of account reads (companies, team, settings, setup run).
 */
export const LEDGER_KEYS = [
  "dashboard",
  "review",
  // FLOW-984: the open count and next cursor of the review read; a refetch of "review" rewrites them.
  "review-meta",
  "review-anomalies",
  "unpaid",
  "filed-today",
  "categories",
  "mercury",
  "project",
  "project-category",
  "project-waiting",
  "projects-cash",
  "profit-months",
  "txn",
  // FLOW-957: a Mercury sync brings notes and attachments into the thread.
  "txn-thread",
  "txn-thread-counts",
  "line-meta",
  "line-split",
  "line-split-loan",
  "loan-split",
  "breakdown",
  "breakdown-lines",
  // FLOW-161: the reports' balance sheet (the P&L statement sits under "dashboard").
  "balance-sheet",
  // FLOW-1118: the member share report reads each property's open loan balance, which a sync's payment lowers.
  "member-report",
  // FLOW-1127: the forecast's inputs: each property's rent, costs and loan terms, which a sync changes.
  "member-projection",
  "month-forecast",
  "missing-bills",
  "recurring-changes",
  // FLOW-1437: this month's payments off their usual amount, which a sync's new line changes.
  "recurring-amount-changes",
  "transfer-matches",
  "transfer-match-count",
  // FLOW-1135: the utility bills not paid back, Home's count and a property's utilities, which a sync changes.
  "utility-refunds",
  "utility-refund-count",
  "utility-payers",
  // FLOW-1159: the money in around a bill, which a sync changes.
  "utility-income",
  "recurring-schedule",
  "payment-recurring",
  "party-charges",
  "party-line",
  "loans",
  "company-currency",
  "company-overhead",
  // FLOW-1166: the closed date, which the assistant sets (set_books_closed_through).
  "books-closed",
  "search",
  "receipt-match",
  "jev-connector",
  "jev-review",
  "jev-review-queue",
  "setup-suggestions",
  "setup-review-resolved",
  // FLOW-955: Jev's bookings waiting in לאישור, and the accounts the composer can book on.
  "jev-bookings",
  "composer-accounts",
] as const;
