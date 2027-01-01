// MCP tools: the descriptions of FLOW-1387's bank reconciliation tools (decision 0276), listed in
// tools_specs.ts through tools_ledger_specs.ts.

function spec(name: string, description: string, properties: Record<string, unknown>, write: boolean) {
  return {
    name,
    description,
    inputSchema: { type: "object", properties, additionalProperties: false },
    annotations: write
      ? { readOnlyHint: false, destructiveHint: true, idempotentHint: true }
      : { readOnlyHint: true, destructiveHint: false, idempotentHint: true },
  };
}

const REC =
  "A reconciliation: reconciliation_id, bank_account_id, currency, statement_date, status (open or finished), opening_balance_minor, cleared_minor (the cleared lines' sum, signed: deposits positive), cleared_count, ending_balance_minor, difference_minor (opening + cleared - ending; 0 to finish), finished_at, finished_by_name, changed_since[] (a cleared line a bank sync changed or removed after it cleared: transaction_id, cleared_amount_minor, cleared_cash_date, amount_minor, cash_date, removed; transfer true on a transfer leg) and created_at.";

const RULES =
  "Rules (FLOW-1387, decision 0276): a bank account is a Mercury account: bank_account_id is the account id of list_bank_connections' accounts[] (a line's provider_meta account_id). A statement's lines are that account's posted lines paid on or before statement_date that no other statement cleared, and its transfer legs (FLOW-1440, decision 0284): a transfer between two of the company's synced accounts (an own-account or treasury transfer, a card autopay) is not in the books, so its posted leg on each account is listed with transfer true and its id in transaction_id; it clears like a line and never touches profit and loss. A statement finishes only when it balances; finishing locks its cleared lines' money (amount, currency, dates, removal) against a person's change (the line is reconciled) while their category and project stay free; a bank sync is never refused, and its later change shows in changed_since. One open statement per account at a time; each statement opens at the previous finished one's ending balance.";

export const RECONCILE_READ_SPECS = [
  spec(
    "list_reconciliations",
    `The company's bank reconciliations (any member reads it), by account and newest statement first: reconciliations[] and unreconciled_before_last[] (per account, the lines and transfer legs dated on or before its last finished statement that no statement cleared, usually a late sync: lines and amount_minor; clear them on the next statement). bank_account_id narrows to one account. ${REC}`,
    { bank_account_id: { type: ["string", "null"] } },
    false,
  ),
  spec(
    "get_reconciliation",
    `One reconciliation (any member reads it) with lines[]: the lines that can clear on it (transaction_id, cash_date, amount_minor, description, cleared; transfer true on a transfer leg), by cash date, at most limit (1 to 2000, default 2000); lines_truncated says whether more follow (the summary figures count them all). offset (default 0) skips that many lines, so the next page starts at offset plus the lines got; uncleared_only true leaves out the lines already cleared on this statement (its lines carry no cleared: none is), so a first statement's long list shrinks as it is cleared. A reconciliation as in list_reconciliations. A later page (offset above 0) carries only reconciliation_id, status, lines[], lines_truncated and, when it is not empty, changed_since[]: read offset 0 for the other figures. Another company's or an unknown id is not_found.`,
    {
      reconciliation_id: { type: "string" },
      limit: { type: ["integer", "null"] },
      offset: { type: ["integer", "null"] },
      uncleared_only: { type: ["boolean", "null"] },
    },
    false,
  ),
];

export const RECONCILE_WRITE_SPECS = [
  spec(
    "start_reconciliation",
    `Start reconciling a bank statement (owner or editor): bank_account_id, statement_date (YYYY-MM-DD, not after today, after the account's last statement), ending_balance_minor (the statement's ending balance, signed), opening_balance_minor (required for the account's first statement; afterwards it is the last statement's ending balance and may be left out), clear_all (default true: every line on the statement is cleared at once; then unclear what the statement does not show). ${RULES} Refused: bank account not found; a reconciliation of this account is open; the statement date is after today; the statement date is not after the last reconciliation; the first reconciliation needs opening_balance_minor; opening_balance_minor must be the last reconciliation's ending balance. Returns the reconciliation and undo_kind reconcile_start; undo is kind reconcile_start with the reconciliation id and deletes it while it reads as written.`,
    {
      idempotency_key: { type: "string" },
      bank_account_id: { type: "string" },
      statement_date: { type: "string" },
      ending_balance_minor: { type: "integer" },
      opening_balance_minor: { type: ["integer", "null"] },
      clear_all: { type: ["boolean", "null"] },
    },
    true,
  ),
  spec(
    "clear_reconciliation_lines",
    `Clear (cleared true) or unclear (false) lines on an open reconciliation (owner or editor): transaction_ids (1 to 500, from get_reconciliation's lines). Rules as in start_reconciliation. Refused: reconciliation not found; the reconciliation is finished; a line is not on this account's statement. Returns the reconciliation (with the new difference_minor) and undo_kind reconcile_clear; undo is kind reconcile_clear with the reconciliation id.`,
    {
      idempotency_key: { type: "string" },
      reconciliation_id: { type: "string" },
      transaction_ids: { type: "array", items: { type: "string" } },
      cleared: { type: "boolean" },
    },
    true,
  ),
  spec(
    "set_reconciliation",
    `Finish, reopen or delete a reconciliation (owner or editor). action finish: only when difference_minor is 0 (the reconciliation does not balance), and it locks the cleared lines. reopen: the account's latest finished statement only (reopen the later reconciliation first), with reason (3 to 200 characters, kept in the audit trail); the lines unlock. delete: an open statement only, its cleared marks go. Rules as in start_reconciliation. Refused: reconciliation not found; the reconciliation is finished; the reconciliation is open. Returns the reconciliation (or deleted) and undo_kind reconcile_finish, reconcile_reopen or reconcile_delete; undo with that kind and the reconciliation id puts it back while it reads as written.`,
    {
      idempotency_key: { type: "string" },
      reconciliation_id: { type: "string" },
      action: { type: "string", enum: ["finish", "reopen", "delete"] },
      reason: { type: ["string", "null"] },
    },
    true,
  ),
];
