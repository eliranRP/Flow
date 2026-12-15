// MCP tools: the descriptions of FLOW-155's prepaid schedule tools and FLOW-156's books-closed date,
// merged into the ledger specs (tools_ledger_specs.ts), listed in tools_specs.ts.

function spec(
  name: string,
  description: string,
  properties: Record<string, unknown>,
  write: boolean,
) {
  return {
    name,
    description,
    inputSchema: { type: "object", properties, additionalProperties: false },
    annotations: write
      ? { readOnlyHint: false, destructiveHint: true, idempotentHint: true }
      : { readOnlyHint: true, destructiveHint: false, idempotentHint: true },
  };
}

// The rules every prepaid tool shares, so each description stands alone.
const RULES =
  "Rules: a posted month is a normal journal entry (Prepaid, an asset account, to the expense category, on the project) and moves no cash, so no cash view or bank total changes; planned months are not on the books and show in no report; a daily job posts every month that is due and a re-run posts nothing; a start month in the past backfills the months already due with their original dates; the books-closed date (set_books_closed_through) blocks adding, changing or removing a posted month on or before it (the books are closed through YYYY-MM-DD). A line held by a schedule (the payment, a refund, a posted month's entry) is locked against other tools (the line is in a prepaid schedule; the entry belongs to a prepaid schedule): change it with the prepaid tools.";

// Another company's schedule and line are refused with these two messages.
const FOREIGN =
  'Another company\'s schedule is refused as "The write was refused."; another company\'s line as "transaction not found".';

export const PREPAID_READ_SPECS = [
  spec(
    "list_prepaid_schedules",
    `The company's prepaid amortization schedules (FLOW-155; any member reads it), newest first: books_closed_through (YYYY-MM-DD or null) and schedules[] with schedule_id, transaction_id (the payment line), description, project_id and project_name, expense_category_id and expense_category_name, currency, total_minor, posted_minor (on the books so far), refunded_minor, remaining_minor, months, months_posted, next_date (the next planned month, null when none), status (active, completed or ended), ended_on, end_mode and ended_by: why an ended schedule ended, person (end_prepaid_schedule) or payment_removed (its payment line was removed by a bank sync: the planned months were dropped and nothing was written to the ledger; the payment's own lines left the books with it, while the posted months stay expensed against a payment that was removed until the schedule is deleted, so remaining_minor is not a balance for it; to clear the posted months, delete the schedule (delete_prepaid_schedule); it stays ended if the line comes back, so delete it and create a new one if the payment is real again), null when not ended or ended before 2026-11-13. status (optional) keeps one status. ${RULES}`,
    {
      status: {
        type: ["string", "null"],
        enum: ["active", "completed", "ended", null],
      },
    },
    false,
  ),
  spec(
    "get_prepaid_schedule",
    `One prepaid schedule with every row (FLOW-155; any member reads it): the schedule fields as list_prepaid_schedules gives them, rows[] (seq, due_date, amount_minor, kind amortization or end_expense, status posted or planned, entry_id: the journal entry once posted, else null) and refunds[] (transaction_id, amount_minor). id is the schedule_id. Another company's or an unknown schedule returns not_found. ${RULES}`,
    {
      id: { type: "string" },
    },
    false,
  ),
];

export const PREPAID_WRITE_SPECS = [
  spec(
    "create_prepaid_schedule",
    `Spread a payment over months as expense (FLOW-155; owner or editor): a cost paid in one go, such as a year of insurance, is held on the Prepaid expenses asset account and moved to expense_category_id month by month. transaction_id is the payment line; amount_minor (optional, a positive integer in minor units, at most the line; default the whole line: a smaller amount splits the line, the rest keeps its category); expense_category_id is an expense category counted in the P&L; project_id (optional) is the project the expense lands on; start_month is YYYY-MM (a real month); months is 1 to 120; day_of_month (optional, 1 to 28, default the line's day) is the day each month is dated; prepaid_account_id (optional) is an asset account from list_accounts, default the account named Prepaid expenses (made if missing); description (optional, up to 120). The total is split evenly, rounded to the minor unit, and the last month takes the rest. Refused: (transaction not found ; the line is not an expense ; the line is not posted ; the line is a journal entry ; the line is in another currency ; a line with VAT can't be prepaid yet ; the line is switched into the P&L ; the line is already in a prepaid schedule ; line is already split ; line has a loan split ; amount is above the line ; the category must be an expense category counted in the P&L ; category not found ; the prepaid account must be an asset account ; the books are closed through YYYY-MM-DD). ${FOREIGN} A past start posts the months already due at once. ${RULES} Returns schedule_id, prepaid_account_id, prepaid_category_id, total_minor, rows[], posted_count, remaining_minor and undo_kind prepaid_create; undo is kind prepaid_create with the schedule id and removes the schedule and its entries and puts the line back while it reads as written. The Prepaid expenses account it made stays.`,
    {
      idempotency_key: { type: "string" },
      transaction_id: { type: "string" },
      expense_category_id: { type: "string" },
      project_id: { type: ["string", "null"] },
      start_month: { type: "string" },
      months: { type: "integer", minimum: 1, maximum: 120 },
      amount_minor: { type: ["integer", "null"], minimum: 1 },
      day_of_month: { type: ["integer", "null"], minimum: 1, maximum: 28 },
      prepaid_account_id: { type: ["string", "null"] },
      description: { type: ["string", "null"] },
    },
    true,
  ),
  spec(
    "attach_prepaid_refund",
    `Record a refund of a prepaid cost (FLOW-155; owner or editor): transaction_id is the refund line (a posted income line), filed to the schedule's prepaid category (whole, or split when amount_minor is less than the line). amount_minor (optional, positive, minor units) is at most remaining_minor; default the whole line. The months not yet posted are spread again over the months left, so the planned rows add up to what remains. Posted months stay. Refused: (transaction not found ; the line is not income ; the line is not posted ; the line is a journal entry ; the line is in another currency ; a line with VAT can't be prepaid yet ; the line is switched into the P&L ; the line is already in a prepaid schedule ; line is already split ; line has a loan split ; amount is above the line ; amount is above what remains ; the schedule is not active ; the books are closed through YYYY-MM-DD). ${FOREIGN} ${RULES} Returns the schedule, rows[] and undo_kind prepaid_refund; undo is kind prepaid_refund with the schedule id and puts the line and the planned rows back while it reads as written.`,
    {
      idempotency_key: { type: "string" },
      schedule_id: { type: "string" },
      transaction_id: { type: "string" },
      amount_minor: { type: ["integer", "null"], minimum: 1 },
    },
    true,
  ),
  spec(
    "update_prepaid_schedule",
    `Change the months still to come of a prepaid schedule (FLOW-155; owner or editor). Give at least one of months (the new total number of months, 1 to 120, more than the months already posted: the planned rows are spread again over the rest), expense_category_id (an expense category counted in the P&L) and project_id. Only planned rows change; posted months keep their category and project. The project cannot be cleared: a null field is left as it is. Refused: (months must be above the months posted ; the schedule is not active ; the category must be an expense category counted in the P&L ; category not found ; nothing to change). Another company's schedule is refused as "The write was refused." ${RULES} Returns the schedule, rows[] and undo_kind prepaid_update; undo is kind prepaid_update with the schedule id and puts the old plan back while it reads as written.`,
    {
      idempotency_key: { type: "string" },
      schedule_id: { type: "string" },
      months: { type: "integer", minimum: 1, maximum: 120 },
      expense_category_id: { type: "string" },
      project_id: { type: "string" },
    },
    true,
  ),
  spec(
    "end_prepaid_schedule",
    `Stop a prepaid schedule early (FLOW-155; owner or editor), e.g. a policy cancelled: the planned rows from from_month (YYYY-MM) on are dropped. remaining is expense (one last row in from_month, on the schedule's day, takes everything left and is posted at once if due) or keep (what is left stays on the Prepaid account as an asset, for example a refund still to come). The schedule becomes ended, with ended_by person. It never removes a posted month. Refused: (the schedule is not active ; from_month is before the last posted month ; the books are closed through YYYY-MM-DD). Another company's schedule is refused as "The write was refused." ${RULES} Returns the schedule, rows[] and undo_kind prepaid_end; undo is kind prepaid_end with the schedule id and restores the planned rows while it reads as written.`,
    {
      idempotency_key: { type: "string" },
      schedule_id: { type: "string" },
      from_month: { type: "string" },
      remaining: { type: "string", enum: ["expense", "keep"] },
    },
    true,
  ),
  spec(
    "delete_prepaid_schedule",
    `Delete a prepaid schedule (FLOW-155; owner or editor): every posted entry is removed as a journal entry undo does, the planned rows go, and the payment line and the refund lines get their category and split back as they were before. Refused: (the books are closed through YYYY-MM-DD) when a posted month is dated on or before the books-closed date. Another company's schedule is refused as "The write was refused." ${RULES} Returns schedule_id, the number of entries removed and undo_kind prepaid_delete; undo is kind prepaid_delete with the schedule id and creates it again while it reads as written.`,
    {
      idempotency_key: { type: "string" },
      schedule_id: { type: "string" },
    },
    true,
  ),
  spec(
    "set_books_closed_through",
    `Set the books-closed date (FLOW-156): date is YYYY-MM-DD, or null to open the books again. Prepaid writes then refuse to add, change or remove a posted month dated on or before it (the books are closed through YYYY-MM-DD). A setting that would move a figure on or before it is refused too (set_cash_basis, set_category_pnl, set_category_cash, set_category_account, set_overhead_project: the books are closed through YYYY-MM-DD: this setting changes them). Moving the date back or clearing it reopens closed months and needs reason (3 to 200 characters, why the books are reopened), kept in the audit trail (get_changes_after_close, FLOW-1383); a reason on a close is optional. Refused: (only the owner can close the books ; the date is after today ; post the due prepaid rows first ; a due depreciation month is not posted yet: the daily job posts it at 00:47 UTC ; a reason is required to reopen closed books). It is shown in list_prepaid_schedules and get_started. Returns books_closed_through, previous, reason and undo_kind books_closed; undo is kind books_closed with the company id and puts the previous date back while it reads as written.`,
    {
      idempotency_key: { type: "string" },
      date: { type: ["string", "null"] },
      reason: { type: ["string", "null"] },
    },
    true,
  ),
];
