# A complete, tamper-evident audit trail

**Date:** 2026-12-02
**Status:** Accepted (owner, 2026-12-02: the production-readiness plan, phase 1, "Keep files 7 years")
**Amends:** [0226](0226-thread-files-retention.md) (removed notes and files are kept 7 years, not 7 days), [0233](0233-prepaid-schedules.md) item 7 (a reopen of closed books needs a reason)

## Context

The owner wants Flow's books to stand up to an audit for US companies. `public.audit_log` recorded who did what to which row and when, for 14 tables, and only when a user was signed in. It kept no values, so a change could not be read back. Writes with no user (the Mercury sync, the scheduled jobs, migrations) were skipped. The log was deleted with its company, and nothing stopped the service role or the database owner from editing it. Removed notes and files were deleted after 7 days. A journal entry could be corrected in place (0234) but not reversed.

## Decision

1. **Values.** An insert logs the new row (`new_values`), a delete the old row (`old_values`), an update only the changed columns, before and after. A change to `updated_at` alone, or an update that changes nothing, logs nothing. Encrypted keys, nonces and idempotency keys are never logged (`private.audit_clean`).
2. **Every bookkeeping table.** 28 tables join the 14: accounts, journal entries and their counter legs, loans, rates, category switches and schedules, prepaid schedules, rows and refunds, transaction files and notes, invoice paid marks, payment links and match dismissals, transfer, recurring and handover matches, recurring overrides, connections, connector skips and integrations, company viewers, project values, utility payers and refund answers. On `legs`, only the parts a person writes (split parts and loan parts). The derived legs are rebuilt from the line on every posting; the line's own changes are logged.
3. **Every writer.** `actor_kind` is `user` (the app), `mcp` (a flow-mcp token; `source` is `mcp:<credential id>`) or `system` (no signed-in user; `source` is `flow.audit_source` when a function sets it, else the JWT role such as `service_role`, else `application_name` such as `pg_cron`, else the session user).
4. **The log outlives its company and its user.** The foreign keys to `companies` and `auth.users` go; the ids stay. A company's delete logs the company row once. The rows the delete cascades to are not logged one by one. Rows are kept 7 years (`private.audit_purge`, daily) and then deleted, only as a prefix of each company's chain, so what is left stays one unbroken chain. A connection logs only what the person sets (its accounts, labels and dates), not the sync's bookkeeping columns, which clients cannot read and which change on every run.
5. **Append-only.** A trigger refuses any update, delete or truncate for every role, the database owner included, except the sealer setting a row's chain columns once and the purge of rows older than 7 years. The clients and the service role also lose update, delete and truncate. An insert cannot set the chain columns. The table's owner can still switch the trigger off (`alter table … disable trigger`): the chain below then shows the change.
6. **A hash chain per company.** `private.audit_seal` (pg_cron `flow-audit-seal`, every 5 minutes; once in the migration for the rows already there) gives each row `chain_seq`, `prev_hash` and `row_hash = sha256(prev_hash || the row's fields || chain_seq)`. The first row's `prev_hash` is `sha256('flow-audit:' || company id)`. The chain's order is the order rows were sealed in, so a transaction that commits late is still sealed. `private.audit_verify` recomputes it; after a purge the first row left starts the check.
7. **Closed periods.** A write that touches a row whose `doc_date` is on or before the books-closed date is flagged `meta.closed_period`. A sync's change to a closed line is already held for review (FLOW-1166). A move of the books-closed date back, or clearing it, needs a reason of 3 to 200 characters (`mcp_set_books_closed_through(key, date, reason)`), kept in the log as `meta.reason`, and part of the idempotency hash (a reused key with another reason is a conflict). A close takes a reason optionally.
8. **Reversal.** `mcp_reverse_journal_entry(key, entry, date, reason)` posts the entry's legs with the opposite sign on an open date (default today), as a journal entry that keeps the original's direction (crediting an expense makes an expense line with a positive amount, a negative expense), and links it (`journal_entries.reverses_id`, one reversal per entry). The original stays on the books and is held while the reversal stands: undoing, deleting or changing it is refused (`the entry is reversed: undo the reversal first`), so the two keep netting to zero. A prepaid schedule's entry is refused. Undo is `journal_entry` with the reversal's id.
9. **Files.** Removed notes and files are kept 7 years instead of 7 days, so a source document survives; undo of a removal works for that time.
10. **MCP.** Reads (the owner or an editor, as the log's select policy; a viewer, a demo company's viewer included, is refused: FLOW-868, the owner's choice, 2026-12-05): `get_audit_log` (filters, paged), `get_record_history` (a line and every row that points at it), `verify_audit_trail`, `get_changes_after_close`. Write: `reverse_journal_entry`. `set_books_closed_through` takes `reason`. No screen in this phase.

## Alternatives rejected

- **A chain written on insert**, under a lock per company: every write would wait for every other write of the company, and a lock held across a sync could deadlock with a person's write. Sealing every 5 minutes leaves rows unsealed for at most that long.
- **Full rows on every update**: several times the storage, for the same information.
- **Refusing a sync's write into a closed period**: the bank's change would be lost. It is held and flagged instead.
- **Reversal as a contra split**: a one-category entry has no second part to carry a contra credit.

## Consequences

- The log grows with every write, also the syncs'. Unchanged updates are not logged.
- The privacy page says the log is kept 7 years, also after a company is deleted, and that removed files are kept 7 years.
- Rows logged before 2026-12-02 keep no values and read `actor_kind` user; they are sealed like the rest.
- The chain shows a change or a removal inside it, not the removal of the newest rows: no chain head is published outside the database.
- The owner and editors read the values, which can hold personal data the books already hold (an invitee's email, a note's text), for as long as the log keeps them. A viewer does not (FLOW-868).
- `get_audit_log`'s `from` and `to` are UTC days.
