# A transfer between synced accounts counts on a bank reconciliation, outside the books

**Date:** 2026-12-13
**Status:** Accepted (FLOW-1440; the owner's request of 2026-12-13). Follows [0086](0086-mercury.md), [0203](0203-mercury-connections-and-synced-accounts.md) and [0276](0276-bank-reconciliation.md).

## Context

The Mercury sync skips a transfer between two of the company's synced accounts ([0086](0086-mercury.md), [0203](0203-mercury-connections-and-synced-accounts.md)): moving money between your own accounts is not income or spend, and two imported legs would show twice in cash and review. The skip record keeps only the id and the reason. The bank statement still shows the transfer, so an account that pays a synced card's autopay, sweeps to Treasury or funds another synced account can never reconcile ([0276](0276-bank-reconciliation.md)): its cleared lines miss those amounts.

## Decision

1. **The sync keeps each posted leg, outside the ledger.** A skip for `own_account_transfer`, `internal_transfer` or `treasury_transfer` carries the leg (account, signed amount, posted day in the company's day, currency) when the line is posted, in USD and has an amount. `upsert_connector_lines` stores it in `public.bank_transfer_legs` in the same transaction as the lines. Profit and loss, cash, review, search, exports and Home never read that table.
2. **A leg leaves when it no longer stands.** A void (`void_status`) marks it removed; so does the same id arriving as a ledger line (its other account is no longer synced, so the line is money out and counts instead). A leg that comes back is restored.
3. **The reconciliation lists, clears and counts legs beside lines.** A statement's candidates are the account's ledger lines and its legs on or before the statement date that no other statement cleared. A leg is marked `transfer: true`, clears into `bank_reconciliation_transfers` (once per leg), and counts in `cleared_minor`, `difference_minor`, `changed_since`, undo and `unreconciled_before_last`.
4. **History is reread once.** Every Mercury connection's cursor is cleared, as a change of synced accounts does, so the next run lists its history and records the earlier legs.

## Alternatives rejected

- **Import transfers as ledger lines in the transfers category.** It reverses 0086 and 0203 and touches every reader that excludes transfers today (review, search, Home, project cash); the reconciliation is the only reader that needs them.
- **Ask the owner to clear the transfers by hand on each statement.** The statement would still not balance against lines the app does not hold.

## Consequences

- A pending transfer has no leg until it posts, and the sync rechecks only stored ledger lines: its leg is recorded when a later run's window (the 30-day lookback) lists it posted, which covers the usual case.
- A leg leaves only on a void status or when its id becomes a ledger line. A leg is never rechecked after its window; Mercury reports a cancelled transfer with a void status.
- A leg is stored only for an account the owner syncs: a line on an account the owner chose not to sync is skipped as `unsynced_account` before any leg is built.
- "Read only by the reconciliation" is a rule of the code, not of access: a member can read both tables through the API, as with the ledger and reconciliation tables (RLS by company).
- A transfer in another currency has no leg; such an account's statement still needs the owner's attention.
- A cleared leg the bank later voids shows under `changed_since` with `removed: true`; nothing blocks the sync.
