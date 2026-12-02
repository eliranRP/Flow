# Bank reconciliation

**Date:** 2026-12-02
**Status:** Accepted (owner, 2026-12-02: "Add bank reconciliation" on the plan's card)

## Context

An audit asks whether the books' bank lines match the bank's statements, and whether a reconciled period can change afterwards. Flow imports Mercury lines but nothing ties them to a statement.

## Decision

1. **A reconciliation** (`public.bank_reconciliations`) is one bank account's statement: the account (a Mercury account, the line's `provider_meta` `account_id`), the statement date, the opening balance (the account's previous finished statement's ending balance; given for the first), and the statement's ending balance. `public.bank_reconciliation_lines` holds the lines cleared on it, with their amount and cash date as cleared. A line clears on one statement only.
2. **The lines that can clear** are the account's posted lines, not removed, paid on or before the statement date, in the statement's currency, and on no other statement. Starting clears them all by default; the person unclears what the statement does not show.
3. **It finishes only when it balances**: opening plus the cleared lines equals the ending balance.
4. **Finishing locks** the cleared lines' money: a person's change to the amount, currency, cash date, direction, posting or removal is refused (`the line is reconciled`), and a hard delete is refused for everyone. The category and project stay free, as in other accounting software. A bank sync is never refused; its later change to a reconciled line is listed as `changed_since`.
5. **One open statement per account**, after the last one's date. **Reopening** is for the account's latest finished statement only and needs a reason, kept in the audit trail (0272). An open statement can be deleted.
6. **MCP only** (no screen): `start_reconciliation`, `clear_reconciliation_lines`, `set_reconciliation` (finish, reopen, delete), each with an idempotency key and undo; `list_reconciliations` (also the lines on or before a finished statement that no statement cleared, usually a late sync) and `get_reconciliation`. Owner or editor writes; any member reads.

## Alternatives rejected

- **Locking the coding too**: recategorizing a reconciled line does not change the bank balance.
- **Refusing a sync's change to a reconciled line**: the bank's own correction would be lost; it is shown instead.
- **Reconciling against the ledger's single bank account**: Flow's ledger has one Bank/Clearing account for all accounts; statements are per bank account.

## Consequences

- Manual cash and cheque lines carry no bank account and are not reconciled.
