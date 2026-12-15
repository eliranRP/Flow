// MCP tools: the recurring charges' month reads (FLOW-415, FLOW-447, FLOW-1436), split from tools_specs.ts and
// tools_schemas.ts for the file-size limit. The handlers are in tools.ts.

/** FLOW-876: list_recurring_amount_changes lists at most this many, largest difference first, with has_more. */
export const RECURRING_CHANGES_CAP = 500;

export const RECURRING_READS = ["get_recurring_this_month", "get_recurring_schedule", "list_recurring_amount_changes"] as const;
export const RECURRING_READ_ALLOWED: Record<string, Set<string>> = {
  get_recurring_this_month: new Set(),
  get_recurring_schedule: new Set(),
  list_recurring_amount_changes: new Set(),
};

function readSpec(name: string, description: string, properties: Record<string, unknown>) {
  return {
    name,
    description,
    inputSchema: { type: "object", properties, additionalProperties: false },
    annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true },
  };
}

export const RECURRING_READ_SPECS = [
    readSpec("get_recurring_this_month", "Every recurring supplier and customer seen this month (the app's הגיעו החודש), as get_recurring_changes rows without the 20% filter or the dismissals: direction, party_id, party_name, currency, amount_minor, typical_amount_minor, change_percent, changed (true at 20% or more either way), typical_day, transaction_id, project and category, source and pace. Expenses first, then by name.", {}),
    readSpec("get_recurring_schedule", "Every recurring supplier and customer of the company with its state this month (the app's קבועים list): arrived (seen this month), late (past its expected day, as get_missing_bills), soon (due this month, not yet late) or later (its next month is after this one). Rows: direction, party_id, party_name, currency, state, typical_amount_minor (expenses negative), typical_amount_source (owner: set with set_line_usual_amount; computed), amount_minor (this month's lines, only when arrived; a split line counts only the charge's own part), typical_day, pace (month, 2months, quarter or year), next_due_month (YYYY-MM), expected_by, project and category. Order: arrived, late, soon, later; expenses before income; then by day. A supplier or customer whose lines go to several projects has one row per project (project_id), each with its own usual amount and state.", {}),
    readSpec("list_recurring_amount_changes", "Recurring charges whose payment this month differs from their usual amount by more than 1% or 5 units of the currency, whichever is larger (FLOW-1436; get_recurring_changes waits for 20%), past a charge's first month, less what the token's user dismissed in the app. For the user to decide whether the usual amount changed (an escrow analysis, a rate reset, a price rise) or this month was a one-off. A payment split to a loan counts for that loan's charge (the loan's payee: its first, or one the owner marked recurring or moved the loan to) whatever payee name the bank gave it. Each change: direction, party_id, party_name, currency, project_id, project_name, transaction_id (the month's latest line), doc_date, amount_minor (this month's net so far, negative for expenses), typical_amount_minor, typical_amount_source (owner or computed), difference_minor (signed: positive is more than usual), change_percent, suggested_usual_minor (this month's amount, unsigned), line_count, and for a loan payment loan_id, loan_name, components[] (part: interest, principal, escrow or fees; amount_minor, previous_minor: the loan's previous payment's part, scheduled_minor) and changed_part: the part whose change is at least 90% of the difference, or null. Largest difference first, at most 500; has_more is true when there are more. Ask the user; to update from this month, set_line_usual_amount with transaction_id and suggested_usual_minor in major units (a loan's escrow from a date is the loan's own setting). A one-off needs no write: next month is measured against the usual amount again. Any member reads it.", {}),
];
