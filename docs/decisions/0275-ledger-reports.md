# Extended accounting reports for the assistant

**Date:** 2026-12-02
**Status:** Accepted (owner, 2026-12-02: "We do need extended reports but only in MCP")

## Context

The app has two reports, the P&L and the balance sheet (FLOW-1045). For US companies the owner wants the reports an accountant asks for, through the assistant only: no new screen.

## Decision

1. **One rule for every report:** the ledger legs of posted lines that are not removed, by each line's date, draft legs excluded (`private.report_legs`, the rule of `mcp_balance_sheet`). Per currency, never converted. Debits and credits are shown as two positive columns.
2. **`get_trial_balance`**: every account as of a date; balance-sheet accounts from the start, income and expense from the year's start (default 1 January), and the P&L before it as one line, retained earnings from prior periods. Debits equal credits.
3. **`get_general_ledger`**: for a period, every account's opening balance, debits, credits and closing balance; or one account's lines with a running balance, paged. Any account, the P&L ones included (`get_account_lines` stays for the balance-sheet accounts).
4. **`get_journal`**: every line in a period with its legs, paged, each checked to balance.
5. **`get_cash_flow_statement`**: the indirect method. Net income, depreciation (Accumulated depreciation's change) added back, then every other balance-sheet account's change as a cash effect: operating (the system accounts such as escrow, security deposits, prepaid, transfers in transit, suspense), investing (Property and other asset accounts), financing (Loan principal, Owner capital, other liabilities and equity). It reconciles to the bank accounts' change, because every line balances.
6. **`get_depreciation_schedule`**: a year of the fixed assets' schedules (0274): per asset the accumulated depreciation at the start, the year's (posted, planned, prior), at the end and the net book value; totals per property (Schedule E line 18) and for the assets placed in service that year (Form 4562).
7. **Comparisons** compose the existing statements in flow-mcp, so their numbers are the screens': `get_pnl_comparison` (the previous period, the same dates a year earlier, or month columns, at most 24) and `get_balance_sheet_comparison` (two dates), with each change in minor units and percent.

## Alternatives rejected

- **Exporting these reports as files now**: done since in [FLOW-1388](../backlog/tasks/FLOW-1388.md) (2026-12-02, the owner: "make the reports available"): `export_report` builds each as a grid, so the PDF, Excel and CSV renderers draw them as they draw the P&L.
- **A fiscal year other than the calendar year** as a setting: `year_start` is an argument instead.

## Consequences

- The cash flow puts a person's own asset accounts under investing and their liability and equity accounts under financing; Flow keeps no receivables or payables, so no working capital is misfiled. Revisit if receivables or payables arrive.
- The depreciation schedule lists a disposed asset in its year with the depreciation up to its disposal and its book value at year end, as the ledger has it; the disposal itself is reported by dispose_fixed_asset.
- A report narrowed to one project can read unbalanced when a journal entry spans projects; the trial balance's `balanced` and the cash flow's `reconciles` say so.
