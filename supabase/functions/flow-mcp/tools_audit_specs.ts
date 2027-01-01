// MCP tools: the descriptions of FLOW-1383's audit trail tools (decision 0272), listed in tools_specs.ts
// through tools_ledger_specs.ts. Split out to keep those files under the file-size limit.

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

const ENTRY =
  "Each entry: id, at (when), actor_kind (user: the app; mcp: a flow-mcp token; system: no signed-in user, such as a bank sync, a scheduled job or a migration), actor_id and actor_name (null for system), source (app, mcp:<credential id>, or the system writer: service_role, pg_cron, postgres), action (insert, update or delete), entity (the table, e.g. transactions, legs, journal_entries, accounts, loans, prepaid_rows, transaction_files, companies), entity_id, reason (the reason given, e.g. for reopening closed books or a reversal, else null), closed_period (true when the row is dated on or before the books-closed date), old_values and new_values (an update: only the changed columns, before and after; an insert: the whole new row in new_values; a delete: the whole old row in old_values; encrypted keys are never stored; null for rows logged before 2026-12-02, which recorded no values), sealed (true once the row is in the hash chain, within about 5 minutes) and chain_seq. The log is append-only: nothing can change or delete an entry, and rows are kept 7 years, also after the company or the user is deleted.";

export const AUDIT_READ_SPECS = [
  spec(
    "get_audit_log",
    `The company's audit trail (FLOW-1383, decision 0272; the owner or an editor reads it), newest first: entries[], has_more, limit and offset. Filters, all optional: entity (a table name), entity_id (a row's id, e.g. a line, an account, a loan), actor_kind (user, mcp or system), action (insert, update or delete), from and to (YYYY-MM-DD, by when the change was made, both inclusive). limit 1 to 200 (default 50), offset to page. ${ENTRY}`,
    {
      entity: { type: ["string", "null"] },
      entity_id: { type: ["string", "null"] },
      actor_kind: { type: ["string", "null"], enum: ["user", "mcp", "system", null] },
      action: { type: ["string", "null"], enum: ["insert", "update", "delete", null] },
      from: { type: ["string", "null"] },
      to: { type: ["string", "null"] },
      limit: { type: ["integer", "null"] },
      offset: { type: ["integer", "null"] },
    },
    false,
  ),
  spec(
    "get_record_history",
    `One line's whole history (FLOW-1383; the owner or an editor reads it), oldest first (newest_first true: newest first): entries[] and truncated. It holds every change to the line itself and to the rows that point at it: its split and loan parts (entity legs), its journal entry, files, notes, invoice links and paid marks, transfer matches and review rows. The transaction_id argument is the line's id (a bank line, a manual line or a journal entry); a removed or deleted line still has its history. limit 1 to 1000 (default 200); a longer history is reached with newest_first true (its newest entries first) and offset (default 0, to page on). Refused: transaction not found (another company's line, or an id with no history). Each entry as in get_audit_log, without sealed (chain_seq is null until the entry is sealed).`,
    {
      transaction_id: { type: "string" },
      limit: { type: ["integer", "null"] },
      newest_first: { type: ["boolean", "null"] },
      offset: { type: ["integer", "null"] },
    },
    false,
  ),
  spec(
    "verify_audit_trail",
    "Recompute the company's audit hash chain (FLOW-1383; the owner or an editor reads it). Every entry is sealed into a sha256 chain within about 5 minutes: chain_seq, the previous entry's hash and its own. Returns ok (true when every sealed entry's hash, link and place are intact), checked (entries verified), first_seq and last_seq, unsealed (entries not sealed yet, normal for the last few minutes), and first_bad_seq and first_bad_id (the first entry that fails, null when ok). ok false means an entry was changed or removed outside the app: report it to the owner at once.",
    {},
    false,
  ),
  spec(
    "get_changes_after_close",
    `What changed after the books were closed (FLOW-1383; the owner or an editor reads it), newest first: books_closed_through (YYYY-MM-DD or null), entries[], has_more, limit and offset. It lists every write that touched a row dated on or before the books-closed date at the time (closed_period true; usually a bank sync's change that was held for review), and every move of the books-closed date (entity companies, books_closed_through in old_values and new_values, with the reason given for a reopen). limit 1 to 200 (default 50), offset to page. Each entry as in get_audit_log.`,
    {
      limit: { type: ["integer", "null"] },
      offset: { type: ["integer", "null"] },
    },
    false,
  ),
];

export const AUDIT_WRITE_SPECS = [
  spec(
    "reverse_journal_entry",
    "Reverse a posted journal entry (FLOW-1383, decision 0272; owner or editor): a new journal entry with the same legs and the opposite sign, so the two net to zero, while the original stays on the books and in the audit trail. Use it to correct an entry in a closed period (the original cannot be changed there), or whenever a correction should leave a visible trail; update_journal_entry still corrects an entry in an open period in place. journal_entry_id is the entry's line id (get_expense, get_line_legs); date (YYYY-MM-DD, default today) is the reversal's date and must be after the books-closed date; reason (optional, 1 to 200 characters) is kept on the entry and in the audit trail. The reversal's description is 'Reversal: ' and the original's, its reference 'REV ' and the original's reference. Refused: transaction not found; not a journal entry (a bank or manual line); the entry belongs to a prepaid schedule (use the prepaid tools); the entry is already reversed; the books are closed through YYYY-MM-DD (the date is in a closed period); create_journal_entry's refusals. Returns create_journal_entry's fields for the new entry (id, doc_date, currency, description, reference, legs), reverses_id (the original), reason and undo_kind journal_entry; undo is kind journal_entry with the NEW entry's id and removes the reversal while it reads as written.",
    {
      idempotency_key: { type: "string" },
      journal_entry_id: { type: "string" },
      date: { type: ["string", "null"] },
      reason: { type: ["string", "null"] },
    },
    true,
  ),
];
