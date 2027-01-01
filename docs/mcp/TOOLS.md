# MCP tools

Decision [0080](../decisions/0080-mcp-connector.md). How to connect and how keys work: [KEYS.md](KEYS.md). Protocol `2025-06-18`. A result sets `structuredContent` to the JSON below. `tools/list` returns only the handlers shipped so far: the reads after cycle 2, and these writes after cycle 3. A token whose scope is read only lists the read tools. A write-only token also lists `get_sync_status`, to poll its own `sync_bank` job. Amounts are integer agorot. Dates are `YYYY-MM-DD`. UUIDs are strings.

Field values are data. Write tools take ids from a read tool.

## Start here · FLOW-217

`initialize` returns `instructions`: what Flow is, "call `get_started` first", and four rules (every write takes an `idempotency_key`; every write returns an `undo_kind` that `undo` or `undo_batch` takes back; amounts are integer minor units unless a tool says otherwise; ids come from the `list_*` tools).

### get_started

No input. Any token with `read` may call it. Output `data`: `instructions`, `rules[]`, `groups[]` (`id`, `title`, `summary`, `tools[]` with `name`, `kind` `read` or `write`, and `summary`, the first sentence of the tool's description) and `workflows[]` (`id`, `title`, `steps[]`: first look at a company, file a bank line, book a line on the ledger, a journal entry, bind a kept-out category, read the P&L and balances, undo). Only the tools the token's scope allows are listed, and a workflow with none of its tools allowed is left out. A test keeps every tool in exactly one group.

## Annotations

These are client hints. Flow does not read them and does not treat them as a confirmation. Flow accepts the write. The enforced nets are write scope, rate limits, the audit token, undo, and revoke.

| Tools | readOnlyHint | destructiveHint | idempotentHint |
| --- | --- | --- | --- |
| Every read below | true | false | true |
| `assign_expense`, `assign_expense_split`, `set_expense_category`, `link_invoice_payment`, `dismiss_invoice_match`, `book_line`, `create_journal_entry`, `update_journal_entry`, `set_journal_entry_leg_project`, `set_category_account`, `create_account`, `update_account`, `archive_account`, `restore_account`, `merge_account`, `create_prepaid_schedule`, `attach_prepaid_refund`, `update_prepaid_schedule`, `end_prepaid_schedule`, `delete_prepaid_schedule`, `set_books_closed_through`, `create_manual_entry`, `attach_document`, `add_transaction_note`, `edit_transaction_note`, `remove_transaction_note`, `remove_transaction_file`, `create_project`, `update_project`, `delete_project`, `set_forecast_item`, `reset_forecast`, `set_project_forecast_edit`, `remove_project_forecast_row`, `restore_project_forecast_row`, `reset_project_forecast`, `create_category`, `create_projects`, `create_categories`, `sync_bank`, `set_bank_accounts`, `answer_bank_account`, `confirm_transfer_match`, `dismiss_transfer_match`, `hide_category`, `set_category_pnl`, `set_overhead_project`, `rename_company`, `add_loan`, `update_loan`, `attach_loan_payment`, `set_loan_rate`, `set_loan_payment`, `set_loan_index`, `set_loan_refinance`, `set_index_rate`, `split_line`, `set_line_pnl`, `set_lines_pnl`, `set_invoice_paid`, `detach_loan_payment`, `set_loan_part_category`, `set_loan_category_from`, `delete_category`, `move_category_lines`, `set_company_currency`, `set_tax_bracket`, `set_land_account`, `set_loan_closing_paid`, `confirm_loan_review`, `set_member_report`, `refresh_treasury_yields`, `rename_category`, `set_category_parent`, `set_category_group`, `create_project_group`, `set_project_group`, `set_project_not_relevant`, `set_jev_mode`, `set_category_cash`, `set_line_cash`, `set_lines_cash`, `set_cash_basis`, `set_line_recurring`, `set_line_pace`, `set_line_usual_amount`, `set_line_end_date`, `answer_recurring_match`, `answer_recurring_handover`, `set_utility_payer`, `answer_utility_refund`, `mark_utility_refunds_seen`, `refile_utility_refund`, `leave_held_change`, `reassign_recurring_charge`, `undo_jev_prefill`, `undo`, `undo_batch` | false | true | true |

## Which id

| Tool | Argument | Kind |
| --- | --- | --- |
| `get_expense`, `assign_expense`, `assign_expense_split`, `set_expense_category`, `split_line`, `set_line_pnl` | `transaction_id` | `list_review.transaction_id` or `get_expense.id` |
| `undo` `kind: "review"` | `id` | the review-queue id the write closed |
| `undo` `kind: "reassign"` | `id` | the `reassign_undo` id |
| `undo` `kind: "project"` | `id` | the project id `create_project` or a `create_projects` row returned |
| `undo` `kind: "project_update"` | `id` | the project id `update_project` returned |
| `undo` `kind: "project_delete"` | `id` | the project id `delete_project` returned |
| `undo` `kind: "forecast_item"` | `id` | the write id `set_forecast_item` returned |
| `undo` `kind: "forecast_reset"` | `id` | the write id `reset_forecast` returned |
| `undo` `kind: "project_forecast"` | `id` | the write id `set_project_forecast_edit`, `remove_project_forecast_row`, `restore_project_forecast_row` or `reset_project_forecast` returned |
| `undo` `kind: "category"` | `id` | the category id `create_category` or a `create_categories` row returned |
| `undo` `kind: "category_hidden"` | `id` | the category id `hide_category` returned |
| `undo` `kind: "category_pnl"` | `id` | the category id `set_category_pnl` returned |
| `undo` `kind: "company"` | `id` | the company id `rename_company` returned |
| `undo` `kind: "loan"` | `id` | the loan id `add_loan` returned |
| `undo` `kind: "loan_update"` | `id` | the loan id |
| `undo` `kind: "loan_split"` | `id` | the transaction id `attach_loan_payment` used |
| `undo` `kind: "loan_rate"` | `id` | the rate row id `set_loan_rate` returned |
| `set_loan_index` | `loan_id` | `list_loans` `loans[].id` |
| `undo` `kind: "loan_index"` | `id` | the loan id `set_loan_index` used |
| `set_loan_refinance` | `loan_id`, `new_loan_id` | `list_loans` `loans[].id` |
| `undo` `kind: "loan_refinance"` | `id` | the loan id `set_loan_refinance` used |
| `undo` `kind: "index_rate"` | `id` | the write id `set_index_rate` returned |
| `undo` `kind: "overhead_project"` | `id` | the company id `set_overhead_project` returned |
| `undo` `kind: "line_split"` | `id` | the transaction id `split_line` used |
| `undo` `kind: "line_pnl"` | `id` | the transaction id `set_line_pnl` used |
| `set_line_cash` | `transaction_id` | `get_cash_lines` `rows[].transaction_id` or `get_expense.id` |
| `undo` `kind: "category_cash"` | `id` | the category id `set_category_cash` returned |
| `undo` `kind: "line_cash"` | `id` | the transaction id `set_line_cash` used |
| `undo` `kind: "cash_basis"` | `id` | the company id `set_cash_basis` returned |
| `set_line_recurring`, `get_line_recurring`, `get_line_charges` | `transaction_id` | `get_recurring_changes` `changes[].transaction_id`, `search_expenses` rows, or `get_expense.id` |
| `undo` `kind: "line_recurring"` | `id` | the transaction id `set_line_recurring` used |
| `set_line_pace` | `transaction_id` | as `set_line_recurring` |
| `undo` `kind: "line_pace"` | `id` | the transaction id `set_line_pace` used |
| `set_line_usual_amount` | `transaction_id` | as `set_line_recurring` |
| `undo` `kind: "line_amount"` | `id` | the transaction id `set_line_usual_amount` used |
| `set_line_end_date` | `transaction_id` | as `set_line_recurring` |
| `undo` `kind: "line_end"` | `id` | the transaction id `set_line_end_date` used |
| `answer_recurring_match` | `party_id`, `match_party_id` | `get_missing_bills` `missing[].party_id` and `missing[].suggestion.party_id` |
| `undo` `kind: "recurring_match"` | `id` | the `match_party_id` `answer_recurring_match` used |
| `answer_recurring_handover` | `party_id`, `currency`, `project_id`, `to_party_id` | `get_expected_months` `recurring[].party_id`, `recurring[].currency`, `recurring[].project_id` and `recurring[].handover.party_id` |
| `undo` `kind: "recurring_handover"` | `id` | the `id` (`write_id`) `answer_recurring_handover` returned |
| `reassign_recurring_charge` | `party_id`, `charge_project_id`, `project_id`, `category_id` | `get_recurring_schedule` rows (`party_id`, `project_id` of a split party), `list_projects`, `list_categories` |
| `undo_batch` after `reassign_recurring_charge` | `batch_key` | the `batch_key` it returned |
| `set_invoice_paid` | `transaction_id` | `list_unpaid` `invoices[].id` |
| `undo` `kind: "invoice_paid"` | `id` | the transaction id `set_invoice_paid` used |
| `link_invoice_payment` | `invoice_id`, `transaction_id` | `list_unpaid` `invoices[].id`, `invoices[].match.transaction_id` |
| `undo` `kind: "invoice_link"` | `id` | the invoice id `link_invoice_payment` used |
| `dismiss_invoice_match` | `invoice_id`, `transaction_id` | `list_unpaid` `invoices[].id`, a deposit of the company |
| `undo` `kind: "invoice_dismiss"` | `id` | the invoice id `dismiss_invoice_match` used |
| `detach_loan_payment` | `transaction_id` | `get_loan_schedule` payments, `get_expense.id` of a line with `loan_split` |
| `undo` `kind: "loan_detach"` | `id` | the transaction id `detach_loan_payment` used |
| `set_loan_part_category` | `transaction_ids` | `get_loan_schedule` payments, `get_expense.id` of a line with `loan_split` |
| `undo` `kind: "loan_part_category"` | `id` | the write id `set_loan_part_category` returned |
| `set_loan_category_from` | `loan_id` | `list_loans` `loans[].id` |
| `undo` `kind: "loan_category_from"` | `id` | the write id `set_loan_category_from` returned |
| `delete_loan` | `loan_id` | `list_loans` `loans[].id` |
| `reorder_loans` | `loan_ids` | every `list_loans` `loans[].id` (open and closed) |
| `undo_jev_prefill` | `transaction_id` | `get_jev_suggestions` `suggestions[].transaction_id` with `prefilled` true |
| `undo` `kind: "loan_delete"` | `id` | the loan id `delete_loan` used |
| `undo` `kind: "loan_order"` | `id` | the company id `reorder_loans` returned |
| `set_project_investment` | `project_id` | `list_projects` `projects[].id` |
| `set_category_rehab` | `category_id` | `list_categories` `categories[].id` |
| `undo` `kind: "project_investment"` | `id` | the project id `set_project_investment` used |
| `undo` `kind: "category_rehab"` | `id` | the category id `set_category_rehab` used |
| `remember_supplier_category` | `transaction_id`, `category_id` | `get_expense.id` / `get_expense.category_id`, or `search_expenses` rows |
| `undo` `kind: "supplier_category"` | `id` | the transaction id `remember_supplier_category` used |
| `delete_category` | `category_id` | `list_categories` `categories[].id` |
| `move_category_lines` | `from_category_id`, `into_category_id` | `list_categories` `categories[].id` (the target not hidden) |
| `undo` `kind: "category_delete"` | `id` | the category id `delete_category` used |
| `undo` `kind: "category_move"` | `id` | the source category id `move_category_lines` used |
| `undo` `kind: "company_currency"` | `id` | the company id `set_company_currency` returned |
| `undo` `kind: "tax_bracket"` | `id` | the company id `set_tax_bracket` returned |
| `undo` `kind: "land_account"` | `id` | the company id `set_land_account` returned |
| `undo` `kind: "member_report"` | `id` | the company id `set_member_report` returned |
| `undo` `kind: "loan_closing_paid"` | `id` | the loan id `set_loan_closing_paid` returned |
| `confirm_loan_review` | `loan_id` | `list_loans` `loans[].id` |
| `undo` `kind: "loan_review"` | `id` | the `id` (the write's id) `confirm_loan_review` returned |
| `set_loan_payment` | `loan_id` | `list_loans` `loans[].id` |
| `undo` `kind: "loan_payment"` | `id` | the `id` (the write's id) `set_loan_payment` returned |
| `get_property_returns`, `get_property_return_lines` | `project_id` | `list_projects` id |
| `rename_category` | `category_id` | `list_categories` `categories[].id` |
| `undo` `kind: "category_name"` | `id` | the category id `rename_category` used |
| `get_project_categories` | `id` | `list_projects` `projects[].id` |
| `set_category_parent` | `category_id`, `parent_id` | `list_categories` `categories[].id` |
| `undo` `kind: "category_parent"` | `id` | the category id `set_category_parent` used |
| `get_project_group` | `id` | `list_project_groups` `groups[].id`, or `list_projects` `groups[].id` |
| `set_project_group` | `project_id`, `group_id` | `list_projects` `projects[].id`, `list_project_groups` `groups[].id` |
| `undo` `kind: "project_group"` | `id` | the group id `create_project_group` returned |
| `undo` `kind: "project_group_member"` | `id` | the project id `set_project_group` used |
| `set_project_not_relevant` | `project_id` | `list_projects` `projects[].id` |
| `undo` `kind: "project_not_relevant"` | `id` | the `id` (the write's id) `set_project_not_relevant` returned |
| `set_category_group` | `category_id` | `list_categories` `categories[].id` |
| `undo` `kind: "category_group"` | `id` | the category id `set_category_group` used |
| `undo` `kind: "jev_mode"` | `id` | the company id `set_jev_mode` returned |
| `set_bank_accounts`, `answer_bank_account` | `slot`, `account_ids` / `account_id` | `list_bank_connections` `connections[].slot` and `connections[].accounts[].id` |
| `undo` `kind: "bank_accounts"` | `id` | the connection id `set_bank_accounts` or `answer_bank_account` returned (`list_bank_connections` `connections[].id`) |
| `confirm_transfer_match`, `dismiss_transfer_match` | `out_transaction_id`, `in_transaction_id` | `list_transfer_matches` `matches[].out.transaction_id` and `matches[].in.transaction_id` |
| `undo` `kind: "transfer_match"` | `id` | the money-out line's id the write returned (`out_transaction_id`) |
| `list_utility_refunds`, `list_utility_payers`, `list_utility_months`, `set_utility_payer`, `mark_utility_refunds_seen` | `project_id` | `list_projects` `projects[].id` |
| `set_utility_payer` | `supplier_id`, `currency` | `list_utility_payers` `utilities[].supplier_id` and `utilities[].currency`, or a bill's `supplier_id` in `list_utility_refunds` |
| `answer_utility_refund`, `refile_utility_refund` | `bill_transaction_id`, `payment_transaction_id` | `list_utility_refunds` `bills[].bill_transaction_id` and `bills[].payment.transaction_id` |
| `list_utility_income` | `bill_transaction_id` | `list_utility_refunds` `bills[].bill_transaction_id` (or `list_utility_months` `months[].bills[].bill_transaction_id`) |
| `undo` `kind: "utility_payer"`, `"utility_refund"`, `"utility_refunds_seen"`, `"utility_refile"` | `id` | the `id` (the write) the tool returned |
| `book_line` | `legs[].account_id` | `list_accounts` `accounts[].id` (`bookable` true) |
| `create_journal_entry` | `legs[].account_id`, `legs[].project_id` | `list_accounts` `accounts[].id` (`bookable` true, not the bank), `list_projects` |
| `undo` `kind: "journal_entry"` | `id` | the line id `create_journal_entry` returned |
| `update_journal_entry`, `set_journal_entry_leg_project`, `get_journal_entry_history` | `journal_entry_id`, `expected_version` | the entry's line id (`get_expense` `id`, `get_line_legs` `transaction_id`) and its `journal_entry.version` there |
| `undo` `kind: "journal_entry_update"` | `id` | the entry id `update_journal_entry` took |
| `set_category_account` | `category_id`, `account_id` | `list_categories` (a kept-out category), `list_accounts` `accounts[].id` (an asset or liability system account) |
| `undo` `kind: "category_account"` | `id` | the category id `set_category_account` took |
| `update_account`, `archive_account`, `restore_account`, `undo` `kind: "account_*"` | `account_id`, `id` | `list_accounts` `accounts[].id` (a company account, `is_system` false) |
| `merge_account` | `from_account_id`, `into_account_id` | `list_accounts` `accounts[].id`; undo `account_merge` takes the from id |
| `get_balance_sheet` | `project_id` | `list_projects` |
| `get_account_lines` | `account_id`, `project_id` | `get_balance_sheet` `currencies[].assets/liabilities/equity.accounts[].account_id` or `list_accounts` `accounts[].id` (an asset, liability or equity account), `list_projects` |
| `get_pnl_statement` | `project_id` | `list_projects` |
| `create_prepaid_schedule` | `transaction_id`, `expense_category_id`, `project_id`, `prepaid_account_id` | `list_review.transaction_id` or `get_expense.id` (a posted expense line), `list_categories` (an expense category counted in the P&L), `list_projects`, `list_accounts` `accounts[].id` (an asset account) |
| `get_prepaid_schedule`, `update_prepaid_schedule`, `end_prepaid_schedule`, `delete_prepaid_schedule`, `attach_prepaid_refund` | `id`, `schedule_id` | `list_prepaid_schedules` `schedules[].schedule_id` |
| `attach_prepaid_refund` | `transaction_id` | the refund line: a posted income line |
| `undo` `kind: "prepaid_create"`, `"prepaid_update"`, `"prepaid_refund"`, `"prepaid_end"`, `"prepaid_delete"` | `id` | the schedule id the write returned |
| `undo` `kind: "books_closed"` | `id` | the company id `set_books_closed_through` used |
| `leave_held_change` | `transaction_id` | `list_review.transaction_id` of a row with `reason` `closed_month_change` |
| `undo` `kind: "held_change_left"` | `id` | the transaction id `leave_held_change` used |
| `book_line`, `get_line_legs` | `transaction_id` | `list_review.transaction_id`, `get_cash_lines` `rows[].transaction_id`, `search_expenses` rows, or `get_expense.id` |
| `undo` `kind: "book_line"` / `kind: "line_split"` | `id` | the line id `book_line` returned (`data.id`) |
| `remove_member` | `member_id` | `list_team` `members[].user_id` |
| `undo` `kind: "member_remove"` | `id` | the member's user id |

A review-queue id in a transaction argument is `validation` and the message is `id is not a transaction; list_review.id is the review id`.

## Envelope

Success: `{ "ok": true, "data": {} }`.

Failure: `{ "ok": false, "error": { "code": "not_found", "message": "not found" } }`. Tool failures set MCP `isError` true. HTTP 401 and 429 are not tool results.

An argument the tool does not take is `validation` with the message `<field>: unknown field`, and an identity argument (`company_id`, `user_id` and the like) `<field>: set by the connection, not an argument`. `add_loan`, `update_loan` and `attach_loan_payment` name every failing field the same way, `field: what it takes`, joined by `; ` (for example `interest_only_months: required with kind interest_only` or `parts.escrow: an amount of zero or more, at most two decimals, not rounded`). Other tools still answer `validation` for a malformed value (FLOW-414). `split_line` and `assign_expenses` keep `message` `validation` and add `detail`, the first rule that failed, after the path of the part it is about when there is one (FLOW-949): `{ "code": "validation", "message": "validation", "detail": "at most one rest part" }`. The `split_line` rules are `parts must be none or 2 to 50`, `at most one rest part`, and per part `a part gives exactly one of amount_minor, percent or rest`, `category_id is required unless rest`, `gross_up requires amount_minor` and `effect only on a gross_up part` (for example `parts.1: gross_up requires amount_minor`; in `assign_expenses`, `items.0.parts: parts must be none or 2 to 50`). A malformed value or an unknown field reads `field: what is wrong` or `field: unknown field`. Other refusals have no `detail`.

## Tool list changes

`initialize` says `listChanged: true` and returns an `Mcp-Session-Id` that stamps the tool list the token sees. After a deploy changes that list, a `tools/call` from an older session that accepts `text/event-stream` is answered as a stream: `notifications/tools/list_changed` first, then the reply. List the tools again on that notification. Without a session id, or with `Accept: application/json` only, the reply is plain JSON ([0119](../decisions/0119-mcp-bulk-setup.md)).

`code` is `forbidden`, `validation`, `not_found`, `conflict`, `already_closed`, `refused`, or `unavailable`. `forbidden` is a token whose scope does not allow the tool. `conflict` has three causes: an `idempotency_key` already used with another tool or other input; an undo of a row that changed since the write (its project, category, `pnl_role`, shares, parts, name or flag differ from the snapshot in `private.mcp_writes`); and an undo that would delete a project or category something still points at (see `create_project`). An undo of `reassign` is also `conflict`, with the message `line changed since`, when the line's filing (its provenance flags, shares or overhead as well) changed since the filing (FLOW-1166); a `loan_split` undo then leaves the line's project as it is (`project_restored` false). An undo of `loan_detach` is also `conflict` when the line was matched again, its parts no longer fit, or a demand loan has a later payment matched (see `detach_loan_payment`). Nothing is written, and the message is `conflict`. `unavailable` with message `retry` is a deadlock, serialization failure or lock timeout. It is not stored, so the same idempotency key can be sent again. In a batch tool (`create_categories`, `create_projects`, `set_lines_pnl`, `assign_expenses`, `undo_batch`) such a row reads code `unavailable` inside the stored batch response, so send that row again under a new key. `stale` is not a tool code. It is the app's אישור path only, when the shown project or category differs from the stored row.

`refused` messages are only the `resolve_review` refusals: `no company`, `unknown review action`, `review item not found`, `shared costs are split, not assigned to one project`, `category is required`, `project or category not found`, `category kind must match the direction`, `project and category are required`, plus `transaction not found`, `category not found`, `project name is too short`, `project already exists`, `category name is too short`, `category already exists`, `unknown category kind`, `in use`, `loan category is fixed`, `project not found`, `parts must sum to the line`, `line has a loan split`, `line has a split by category`, `line has an open review`, `category does not fit the loan part`, `attach_loan_payment`'s `parts don't add up`, `not enough schedule rows`, `fees exceed the line` and `fees category required` ([0130](../decisions/0130-loan-fees-installments.md)), `rate before the loan start`, `rate not found`, `a demand loan has no schedule rows`, `payment before the loan start` and `a later payment is already attached` ([0132](../decisions/0132-loan-kinds-rates.md)), `line has no loan split` ([0136](../decisions/0136-loan-unmatch.md)), `payment has no such part`, `switch before the loan start`, `switch not found` and `a loan payment is an expense line` ([0227](../decisions/0227-loan-part-category-override.md)), `journal entry is fixed`, `a journal entry has no bank leg`, `a journal entry takes category and balance-sheet accounts`, `a journal entry needs a leg in the P&L` and `a journal entry must change the P&L` ([0228](../decisions/0228-journal-entries.md)), `a reason is required to reopen closed books`, `the entry is already reversed` and `not a journal entry` ([0272](../decisions/0272-audit-trail.md)), the fixed asset refusals of [0274](../decisions/0274-depreciation.md), `the category posts to Suspense`, `the category is counted in the P&L`, `a loan part category posts by its part` and `a category posts only to a balance-sheet account` ([0231](../decisions/0231-journal-income-category-account.md)), and `The write was refused.` The database's own loan split checks come out in these words too: a part's category that does not fit is `category does not fit the loan part`, parts that do not add up or are not interest, escrow and principal once each `invalid loan parts`, another currency `loan currency mismatch`, and principal past the balance `loan balance exceeded` (before 0227 they were `The write was refused.`) An undo id that is not in `private.mcp_writes` for this user is `not_found`. A row that is missing or belongs to another company is answered the same way on every tool: write tools return `refused` with a `... not found` message, and read tools and `undo` return `not_found`. Neither says whether the id exists in another company.

Writes take `idempotency_key` (1–128 characters). The token id on the audit row comes from the JWT claim `mcp_tid`, not from this object.

No tool takes `company_id`, `user_id`, `sub` or `mcp_tid`: the token decides the company and the user, so an argument with one of these names is `validation` on every tool, `add_loan` and `update_loan` included ([FLOW-211](../backlog/TASKS.md#flow-211)).

## Reads · cycle 2

These reads need the standby signing key. Without it, `tools/list` is empty and `tools/call` is a tool error with `isError`. A token without `read` is `forbidden`.

### list_projects

`get_dashboard`. Omit both dates for all time. `basis` is `invoiced` or `cash`. Without it the tool counts on the company's date choice ([0170](../decisions/0170-pnl-follows-company-basis.md): `set_cash_basis` `paid` is `cash`, `invoice` is `invoiced`; a new company is `cash`), the same as the app.

Input: `{ "from": "2026-09-01", "to": "2026-09-30", "basis": "cash" }`.

Output `data`: `basis` (the basis used: the company's choice when omitted) and `projects[]`: `id`, `name`, `status`, `budget_agorot`, `income_agorot`, `direct_agorot`, `shared_agorot`, `profit_agorot`, `is_overhead`, `group_id` (its project group, null for none), `by_currency[]` (`currency`, `income_minor`, `direct_minor`, `shared_minor`, `profit_minor`). `*_agorot` fields are ILS only; foreign amounts are in `by_currency` minor units (cents for USD).

`groups[]` (FLOW-406, [0164](../decisions/0164-sub-categories-and-groups.md)) lists every project group of the company in order, an empty one too: `id`, `name`, `sort_order`, `project_count`, `income_agorot`, `direct_agorot`, `shared_agorot`, `profit_before_shared_agorot`, `profit_agorot` and `by_currency[]` (the same fields as a project's, company currency first). A group is the sum of its projects' rows for the same dates and basis, so a line still counts once and the company totals don't change. A project is in at most one group, and groups don't nest.

### list_project_groups

`list_project_groups()`. Input `{}`. Output `data.groups[]`: `id`, `name`, `sort_order`, `project_count`, in order. No figures; `list_projects` and `get_project_group` have them.

### get_project_group

`get_project_group(p_id, p_basis, p_from, p_to)`. Input `{ "id", "basis", "from", "to" }`: `from` and `to` are YYYY-MM-DD, both or neither (one alone or `from` after `to` is `validation`); `basis` defaults to the company's choice. Output `data`: the group's row as in `list_projects` `groups[]`, plus `basis`, `from`, `to`, `base_currency` and `projects[]`, the full `list_projects` rows of its projects (in the same order). An unknown id and another company's group are both `not_found`.

### get_project

`get_project(p_id, p_basis, p_from, p_to)`, with no company id. `id` is a project id from `list_projects`. `from` and `to` (YYYY-MM-DD, both or neither; one alone or `from` after `to` is `validation`) limit it to a period ([0129](../decisions/0129-profit-by-month.md)); without them every total is all time. With the same dates and basis it matches the `list_projects` row. The period scopes every P&L field, the category lists, `transactions[]` (an income line on `cash` by its cash date, everything else by `doc_date`; this list picks by the line's direction, the totals by its category's kind, so a refund filed to an income category can sit on the other side of a period edge) and the overhead share; `pending_*` and `loans` ignore it. The output echoes `from` and `to` (null for all time) and carries `group_id`, the project's group (from `list_project_groups`), or null (FLOW-1243), and `not_relevant`, the kinds the user marked not relevant (`arv`, `budget`; `[]` when none; `set_project_not_relevant`, FLOW-1422). `basis` is `invoiced` or `cash` (default the company's choice, the same as `list_projects`, `get_totals` and the app's project screen). Income depends on the basis, and on `cash` an unpaid supplier invoice (an expense `invoice` or `credit` with no cash date) is left out of every field, `categories` included ([0118](../decisions/0118-unpaid-invoices-cash-basis.md)). A malformed `id` or `basis` is `validation`. An unknown id and a project in another company are both `not_found`.

Input: `{ "id": "8c1a0b2e-1111-4000-8000-000000000001", "basis": "cash", "from": "2026-09-01", "to": "2026-09-30" }`.

Output `data`: `id`, `name`, `status`, `state_label`, `budget_agorot`, `sumit_budget_section_id`, `is_overhead`, `after_overhead`, `basis`, `income_agorot`, `direct_agorot`, `shared_agorot`, `profit_agorot`, `overhead_share_agorot`, `overhead_weighted`, `profit_after_overhead_agorot`, `pending_count`, `pending_agorot`, `by_currency[]` (`currency`, `income_minor`, `direct_minor`, `shared_minor`, `profit_minor`), `categories[]` (`id`, `name`, `amount_agorot`, `has_shared_share`), `categories_by_currency[]` (`currency`, `id`, `name`, `amount_minor`, `has_shared_share`), `excluded_categories_by_currency[]` (same fields), `excluded_income_by_currency[]` (`currency`, `id`, `name`, `amount_minor`, `count`; FLOW-121), `other_currencies[]`, `pending_other_currencies[]`, and `transactions[]` (`id`, `description`, `doc_date`, `amount_net`, `currency`, `direction`, `source`, `doc_kind`, `line_status`, `category`, `parts_minor`, `kept_out`), the 40 newest lines, and `loans[]` (`id`, `name`, `currency`, `balance_minor`, `status`, `closed_on`, `kind`, `interest_category_id`, `escrow_category_id`, `principal_category_id`, `fees_category_id`; the four category ids are the loan's own, as in `list_loans`), the loans filed under this project (FLOW-105; empty when none, closed loans included; `status`, `closed_on` and `kind` since [0132](../decisions/0132-loan-kinds-rates.md), as in `list_loans`). Each loan also has its terms, as in `list_loans` (FLOW-446): `principal_minor`, `annual_rate_ppm`, `term_months`, `start_date`, `payment_minor`, `escrow_minor`, `interest_only_months`, `amortization_months`, `rates[]` and `escrow_changes[]` (`effective_date`, `escrow_minor`; FLOW-1435), so the next payment is worked out with the loan schedule rules, not read from here. `loans` is read apart from the P&L and changes none of its numbers. `investment` (FLOW-404, [0143](../decisions/0143-project-investment.md)) is in the project's investment currency, in its minor units (cents for USD): `currency` (default `ILS`; see `set_project_investment`), `purchase_minor`, `arv_minor`, `value_minor` and `value_date` (null until set), `rehab_minor`, `rehab_by_category[]` (`category_id`, `name`, `hidden`, `amount_minor`, largest first; `category_id` and `name` null for lines with no category; the rows add up to `rehab_minor`), `rehab_other_currencies[]` (`currency`, `amount_minor`), `loan_balance_minor`, `loan_balance_other_currencies[]` (`currency`, `balance_minor`; a currency whose open loans add up to 0 is left out), `forced_equity_minor` (ARV − purchase − rehab) and `current_equity_minor` (value − loan balance). Each equity is null while a figure it needs is null, and also while rehab (forced) or an open loan (current) has a currency other than the project's, rather than leave it out. Rehab is all time on the cash basis, whatever `from`, `to` and `basis` say: posted, paid expense lines filed to the project, plus its share of shared lines, whose category counts as rehab (`list_categories` `in_rehab`, see `set_category_rehab`); the project's currency in `rehab_minor`, other currencies in `rehab_other_currencies`. A line with no category counts. A loan payment's parts, fees included, are loan parts and stay out unless the category they sit in is switched on. Rehab follows the category as stored: a line's own `set_line_pnl` switch does not change it, and a guessed kept-out category (`category_suggested`) is out of rehab even while it still counts in `direct_*`. On the overhead project rehab is 0, since its own lines count as overhead. `loan_balance_minor` sums the open loans in the project's currency filed under it; open loans in other currencies are in `loan_balance_other_currencies` and not added in. `*_agorot` fields are ILS only; `by_currency` and `categories_by_currency` are minor units per currency (cents for USD). Each transaction's `amount_net` is in its own `currency`.

Sub-categories (FLOW-406, [0164](../decisions/0164-sub-categories-and-groups.md)): each row of `categories`, `categories_by_currency` and `excluded_categories_by_currency` has `parent_id` (null for a top-level category), and the rows stay one per category, so they still add up to the project's cost with each line once. `category_rollups[]` (`id`, `name`, `amount_agorot`, `own_amount_agorot`, `children`, `has_shared_share`) and `category_rollups_by_currency[]` (`currency`, `id`, `name`, `amount_minor`, `own_amount_minor`, `children`, `has_shared_share`) add one row per parent with sub-categories in that list: the parent's own row plus its children's rows, with `own_*` the parent's own lines (the "בלי תת-קטגוריה" row) and `children` the number of child rows summed. `excluded_category_rollups_by_currency[]` does the same for `excluded_categories_by_currency`. Each category keeps its own P&L switch, so an in-P&L roll-up sums only the rows that are in the P&L. Roll-up rows come base currency first, then by amount. Don't add a roll-up row to the category rows; it is the same money.

Expense lines in a category with `excluded_from_pnl` (see `set_category_pnl`) are left out of `direct_*`, `shared_*`, `profit_*`, `by_currency`, `categories`, and `categories_by_currency`. They are listed per currency in `excluded_categories_by_currency` (minor units, positive for an expense), so nothing disappears. Income filed to the project that is out of the P&L (a kept-out income category, or a line taken out with `set_line_pnl`) is left out of `income_*` and listed by category in `excluded_income_by_currency`, on the same basis as `income_agorot`, in positive minor units with its line `count`. A line whose category is only a guess (`category_suggested`) counts in the P&L even when that category is kept out, until the category is confirmed; a loan category stays kept out either way ([0114](../decisions/0114-kept-out-guesses.md)). `categories`, `categories_by_currency` and `excluded_categories_by_currency` list only confirmed lines, so a guessed line is in `direct_*` but in none of the category lists until it is confirmed. Uncategorised lines stay in the P&L. `transactions[]` still lists the newest lines whatever their category. Each `count` in `other_currencies[]` and `pending_other_currencies[]` counts only lines in the P&L.

`transactions[]` is the 40 newest lines filed to the project, shared with it, or with a part of a split by category (`split_line`) filed to it, by `doc_date`, then `created_at`, then `id`, all newest first, so the list is the same on every call. It is not the P&L. A line still pending at the bank is not listed until it posts ([0184](../decisions/0184-pending-bank-lines-hidden.md)). Each row carries its `line_status` (FLOW-209). Each row also carries `parts_minor`: for a line split by category, the sum of its parts filed under this project (a part with no project keeps the line's project), in the line's currency, signed against the line's own kind (its category's kind, or its direction when it has no category): a part of that kind counts plus, a reversal part (the other kind) counts minus ([0138](../decisions/0138-line-split-review-followups.md)); `0` when the line is split but none of its parts is on this project (so it is still listed, holding nothing here); `null` when the line has no split by category (FLOW-312). A shared line shows its full `amount_net`, not this project's share; the share is in `shared_*`. A line in a kept-out category is listed too, with `kept_out` true: no part of it counts in this project's P&L (its category is kept out, or the owner took the line out with `set_line_pnl`). A posted line follows the P&L's own rows. The app leaves `kept_out` lines out of the project page's month sums.

Mercury income is `invoice_receipt` ([0097](../decisions/0097-mercury-income-invoice-receipt.md)), so it counts the same on both bases and switching `basis` does not change it. On `invoiced`, a Mercury deposit and a SUMIT invoice for the same income both count.

`other_currencies[]` is one row per non-ILS currency: `currency`, `income_minor`, `expense_minor`, `count`. The amounts keep the stored sign. `expense_minor` is negative for normal expenses, and a negative expense (a refund, decision [0103](../decisions/0103-reversals-across-directions.md)) adds a positive amount to it. `income_minor` is positive for normal income, and a negative income line lowers it. `count` counts each bank line once, however many of its rows count here: a split loan payment, a line split by category and a shared line this project has a share of are each one line, as in `get_totals` (FLOW-312; until then it counted once per part). Kept-out categories and lines with `line_status` `pending` (unsettled bank lines) are left out. A posted line that waits for review is counted here and is also in `pending_other_currencies`. `pending_other_currencies[]` covers the non-ILS lines counted in `pending_count` (waiting for review on this project, whatever their `line_status`): `currency`, `expense_minor` (their stored, signed amounts) and `count`.

On the company's overhead project (`is_overhead` true, see `set_overhead_project`), project-filed expense lines count as overhead, so `direct_*` and `categories*` leave them out and `transactions[]` still lists them. Its income and shared shares stay on the project.

### get_project_categories

```json
{ "id": "8c1a0b2e-1111-4000-8000-000000000001", "months": 6 }
```

Read tool, `project_category_months(p_project_id, p_months)`. What each expense category usually costs this project a month, and whether this month looks off ([0149](../decisions/0149-project-category-months.md)). `months` is 3 to 12 (default 6); anything else is `validation`. An unknown project and another company's are `not_found`. It counts what `get_project`'s `categories_by_currency` counts: approved lines filed to the project, split parts filed to it and its share of shared lines, in the P&L only, by `doc_date` (the invoiced basis), with the month in Israel time.

Output `data`: `project_id`, `today`, `this_month` (`YYYY-MM-DD`, the first day of the current month), `months[]` (the first day of each complete month, oldest first) and `categories[]`, one row per category and currency with a cost this month or in those months: `id`, `name`, `group_name`, `currency`, `this_month_minor` (so far), `months_minor[]` (in the order of `months`, 0 when none), `months_seen` (complete months with a positive cost; a refund-only month does not count), `expected_minor` (the median of those months, null when fewer than 3), `typical_day` (the median day of the month its lines fall on in those months, null when none) and `flag`:

- `high`: this month is already above 1.5 × expected and at least ₪200 above it ($50 in other currencies);
- `new`: a cost now after none in those months, of at least ₪500 ($150);
- `missing`: expected is set, today is past `typical_day` and nothing came yet;
- otherwise null.

Rows come base currency first, then by currency, then by this month's cost, highest first. Amounts are positive minor units of the row's currency. A category in a group still has its own row, with `parent_id` (FLOW-406). `parents[]` (`id`, `name`, `currency`, `this_month_minor`, `own_this_month_minor`, `children`, `months_minor[]`) adds one row per parent with sub-categories and currency, its own row and its children's summed month by month, for folding, base currency first. Flags stay per category.

### list_categories

Input `{}`. Output `data.categories[]`: `id`, `name`, `kind`, `hidden`, `is_default`, `excluded_from_pnl`, `loan_part`, `rehab` (the category's rehab switch: `true`, `false`, or null for the default) and `in_rehab` (whether it counts as rehab on a project; see `set_category_rehab`), `lines` (lines on the books in it, whole or by a split part, not removed or void: what `delete_category` sends back to review), `split_lines` (how many of those have a split part in it; delete removes their whole split), `parent_id` (its parent category, see `set_category_parent`; null for a top-level one), `children_count` (how many sub-categories sit under it, hidden ones too), `rollup_lines` (`lines` plus its sub-categories' lines), `group_name` (the parent's name, kept for older clients; null when none), `loan_used` (a loan or a loan payment part uses it, so `delete_category` refuses) and `in_cash` (whether its lines count in the cash view; see [set_category_cash](#set_category_cash)). `loan_part` is `interest`, `escrow`, or `principal` on the three loan categories and null on every other category. It stays the same if a loan category is renamed, so match loan categories by `loan_part`, not by name.

### list_review

`list_review()`, then filter. `limit` defaults to 50 and cannot exceed 100. `supplier` matches part of the supplier's name, or of the customer's on an income line.

Input:

```json
{
  "direction": "expense",
  "reason": "missing_project",
  "supplier": "שיש",
  "query": "מלט",
  "from": "2026-09-01",
  "to": "2026-09-30",
  "limit": 50,
  "offset": 0
}
```

Output `data`: `{ "total", "reviews" }`. `id` is the review-queue id. `transaction_id` is the ledger id. `company_id` is the token's company ([FLOW-704](../backlog/TASKS.md#flow-704)). Also `description`, `doc_date`, `doc_kind`, `amount_net`, `vat_agorot`, `direction`, `reason`, `pnl_role`, `share_count`, `project_id`, `category_id`, `project_name`, `category_name`, `category_suggested`, `project_suggested`, `supplier_name`, `customer_name` (an income line's customer, null when none), `meta` (the line's bank details, see [get_expense](#get_expense)), `line_status` (`pending`, `posted`, or `void`; a pending bank line may still change) and `source` (`sumit`, `mercury`, `manual`, or `photo`) ([FLOW-305](../backlog/TASKS.md#flow-305)). `kept_out` is true when the line does not count in the P&L at all (a line split with one part kept out is not) ([0135](../decisions/0135-line-state-in-lists.md)). `search_expenses` with `scope: "pending"` returns the same rows, so it carries these fields too.

A connector invoice and the receipt that pays it are one item ([FLOW-309](../backlog/TASKS.md#flow-309), [0165](../decisions/0165-invoice-receipt-pairing.md)). The receipt has no item of its own while its invoice waits; approving or changing the invoice files its receipts the same way, and undo of the invoice puts them back. Each item has `receipts` (the invoice's receipts: `transaction_id`, `doc_date`, `amount_gross`, `currency`, oldest first; `[]` on any other line), `paid` (true when they cover the invoice after its credit notes) and `paid_on` (the latest receipt's date, or null).

`forecast_match` is null, or the line the user added to a project's forecast that this bank line came as ([0187](../decisions/0187-forecast-line-match.md)): `month` (`YYYY-MM`), `amount_minor` (what the forecast expected, unsigned), `category_name` and `project_name`. The sync suggested that category (a supplier rule's category is kept) and, on a bank expense, that project with the line queued as `suggested`; on any other line the project stays empty for the owner to pick.

Income that already has a project but only a guess of a kept-out category is queued with `reason` `suggested`: the guess counts in the P&L until it is confirmed, and approving it (or `assign_expense` / `set_expense_category`) confirms it ([FLOW-126](../backlog/TASKS.md#flow-126), [0114](../decisions/0114-kept-out-guesses.md)). A guessed loan category is not queued: it is out of the P&L even as a guess ([FLOW-127](../backlog/TASKS.md#flow-127)).

A line split with `split_line` whose amount the bank sync changed is queued with `reason` `split_mismatch`: its parts no longer sum to it, so it counts whole until new parts are sent (see [split_line](#split_line)).

A bank (Mercury) change to a line in the closed period (on or before `set_books_closed_through`'s date) is not written: the line stays as it is and the item is queued with `reason` `closed_month_change` ([FLOW-1166](../backlog/tasks/FLOW-1166.md), [0266](../decisions/0266-explicit-state-machines.md)). Its `held` says what waits: `kind` (`update`: new provider facts; `void`: the bank dropped the line; `remove`: the SUMIT document is gone), `amount_minor` (the new gross, unsigned, in `currency`; null unless `update`), `currency`, `doc_date`, `cash_date`, `line_status` (the status the change brings: `pending` or `posted`) and `provider` (`mercury` or `sumit`); `held` is null on every other item, and `line_status` on the item is the line's own. Such an item cannot be assigned, split, recategorized or skipped (`the books are closed through YYYY-MM-DD`). It is settled in one of two ways: [leave_held_change](#leave_held_change) keeps the line as it is and approves the item, or moving the closed date back with [set_books_closed_through](#set_books_closed_through) lets the next sync apply the change, which removes the item (a change already left is not applied then, see `leave_held_change`).

### get_expense

`get_transaction` with the transaction id. A missing row is `not_found`. `review_status` is the line's latest review state; while it is `open`, `review_reason` is its reason and `review_id` its review-queue id (the `id` in `list_review`), else `review_id` is null. Output includes `allocations[]` of `{project_id, project_name, share_bp, amount_net}`. A line split with `split_line` also has `line_split` (see [split_line](#split_line)); its parts are what counts, so shares kept from before the split move to `allocations_superseded` and `allocations` is then empty ([FLOW-212](../backlog/TASKS.md#flow-212)).

Output also has `loan_split` ([FLOW-107](../backlog/TASKS.md#flow-107)), from `get_loan_split`: `null` when the line has no loan split (and always for income, which skips the read), else `{loan_id, loan_name, needs_review, by_parts, parts[]}` with `parts` in the order interest, escrow, principal, then fees when the payment has a fees part ([0130](../decisions/0130-loan-fees-installments.md)), each `{part, amount_minor, in_pnl, category_id, category_name}` (the category the part is filed under, [0227](../decisions/0227-loan-part-category-override.md)). `amount_minor` is positive and the parts add up to the line. `by_parts` is true when the P&L counts the line by its parts (three parts, or four with fees, none needs review, no VAT, parts add up), and then `in_pnl` says whether that part counts; the principal is kept out by default. When `by_parts` is false, `in_pnl` is null and the whole line counts under its own category. A failed split read is `refused`, like the row read. Since [0136](../decisions/0136-loan-unmatch.md) `get_transaction` carries `loan_split` itself, so `get_expense` makes no second read. `journal_entry` is `{ reference, version }` when the line is a journal entry (`create_journal_entry`, FLOW-149; `version` is `update_journal_entry`'s `expected_version`, FLOW-174), else null.

The row also has `in_pnl` (whether the line counts in the P&L), `in_pnl_override` (`false` out, `true` in, `null` follows the category; see [set_line_pnl](#set_line_pnl)), `category_excluded_from_pnl`, and `pnl_fixed` (a loan line: `set_line_pnl` refuses it) ([FLOW-108](../backlog/TASKS.md#flow-108)). `category_suggested` is true while the category is only a guess; a guessed kept-out category still counts, so `in_pnl` is true until the category is confirmed ([FLOW-121](../backlog/TASKS.md#flow-121)). `pnl_state` is `in`, `out`, or `mixed`: for a line split by category it reads the parts, so a split with one part kept out is `mixed` while `in_pnl` follows the line's own category; a loan payment counted by its parts is `mixed` too (the principal is kept out), and `pnl_fixed` marks it ([0135](../decisions/0135-line-state-in-lists.md)). `in_cash_override` is the line's cash view switch (`false` out, `true` in, `null` follows the category; see [set_line_cash](#set_line_cash)) and `cash_state` is `in`, `out`, or `mixed` (a line split across categories in and out of the cash view). `cash_state` describes the switch; it does not say the line falls in a given month ([0168](../decisions/0168-cash-flow-view.md)).

Output also has `meta` ([FLOW-304](../backlog/TASKS.md#flow-304)), the line's bank details from `get_line_meta`: `{method, card_last4, card_name, memo, account, counterparty, bank_description}`. `method` is `card`, `ach`, `wire`, `check`, `transfer`, `other`, or null when the provider gave none (manual and most SUMIT lines). `card_last4` is exactly the last 4 digits or null. `card_name` ([FLOW-707](../backlog/TASKS.md#flow-707)) is the nickname the owner gave that card in Mercury (often a property or a purpose), read from the card list each sync, or null; it applies to every line paid with that card, old ones too. `account` is the bank account's name, the nickname the owner gave it in Mercury when there is one; no account number is returned. In `memo` and `bank_description` any run of 5 or more digits keeps only its last 4 (`••1234`). Every field is null when unknown. Lines imported before FLOW-304 have only `method` (from the provider's kind), `counterparty` and `bank_description` until the next sync touches them. A failed meta read is `refused`. `list_review` and `search_expenses` rows carry the same `meta`.

### search_expenses

`scope` is `pending` (default), `filed`, or `all`. `pending` filters `list_review`. `filed` and `all` call `public.search_transactions`. `id` on an expense is the transaction id. Each expense also has `meta` (see [get_expense](#get_expense)).

Filters, all optional ([FLOW-323](../backlog/TASKS.md#flow-323), [0140](../decisions/0140-search-filters.md)):
- `from` and `to` (`YYYY-MM-DD`) bound the document date, both ends included.
- `direction` is `income` or `expense`.
- `project_id` matches the line's project, a share of a shared cost on it, or a split part on it. `none` lists lines on no project.
- `category_id` matches the line's category, or a split or loan split part in it. `none` lists lines with no category and no parts. A parent category also matches its sub-categories' lines (FLOW-406); `category_exact: true` matches its own lines only (with an id, not `none`).
- `amount` finds one figure; `amount_min` and `amount_max` a range, both ends included (not together with `amount`). Each is the line's bank amount (gross) without its sign, in major units of the line's own currency (a comma only separates thousands: `"300,00"` is `validation`, FLOW-1453): `6245.12` finds a $6,245.12 payment or deposit, and a shekel line of ₪6,245.12 too. A minimum above the maximum, a negative amount, or an `amount` of 0 is `validation` ([FLOW-211](../backlog/TASKS.md#flow-211), [0155](../decisions/0155-review-list-speed-search-amount.md)). The same filter takes minor units, like the rest of the API ([FLOW-214](../backlog/TASKS.md#flow-214)): `amount_minor`, `amount_min_minor` and `amount_max_minor`, whole numbers (`624512` finds the same $6,245.12 line). A call uses major or minor fields, not both (`validation`, and the message says so). When nothing matches and a major-unit value is a whole number of 100000 or more, the output has `hint`, which says the value was read in major units and names the `_minor` field to pass instead. `filed` and `all` rows also carry `amount_gross`, the signed bank amount in minor units.

`query` matches the description, the supplier or the customer, in any case. `filed` and `all` rows come newest first. They also carry `currency`, `amount_original`, `line_status`, `customer_name`, `waiting_review`, `kept_out` (as in [0135](../decisions/0135-line-state-in-lists.md)), `split_parts` (the line split's part count, 0 when whole) and `loan_matched`. With `offset` 0, `filed` and `all` also return `months[]` (`month` as `YYYY-MM`, `currency`, `income_minor`, `expense_minor`), newest month first: every matching line's totals, not only the page's, as the rows draw them (a kept-out line adds nothing; an income line with a negative amount is money out, decision [0120](../decisions/0120-income-green-type-scale.md)). A later page returns `months: null`, and `pending` has none ([FLOW-908](../backlog/TASKS.md#flow-908)). With a filter or a `query`, `pending` lets `search_transactions` pick the page, and the rows stay `list_review` rows, newest first. Without either, it lists `list_review` as before.

Input: `{ "scope": "all", "query": "מלט", "from": "2026-06-01", "to": "2026-06-30", "project_id": "…", "limit": 50, "offset": 0 }`.

### get_totals

`get_dashboard`, with no company id. `basis` is `invoiced` or `cash` (default the company's choice, like `list_projects`). Output `data`: `company_id`, `name`, `basis`, `from`, `to`, `income_agorot`, `direct_agorot`, `shared_agorot`, `overhead_agorot`, `expense_agorot`, `unassigned_income_agorot`, `unassigned_expense_agorot`, `overhead_project_id`, `net_profit_agorot`, `excluded_income_agorot`, `excluded_expense_agorot`, `active_projects`, `review_count`, `by_currency[]` (`currency`, `income_minor`, `direct_minor`, `shared_minor`, `overhead_minor`, `expense_minor`, `net_profit_minor`, `excluded_income_minor`, `excluded_expense_minor`, `excluded_count`, `count`, `loan_split_fallback_count`, `unassigned_income_minor`, `unassigned_expense_minor`). The buckets add up ([0101](../decisions/0101-unassigned-and-overhead-project.md)): `direct + shared + overhead + unassigned_expense = expense`, and the projects' `profit_minor` minus `overhead` plus `unassigned_income - unassigned_expense` is `net_profit`, within 1 minor unit per shared loan-split part. Unassigned income has no project. Unassigned cost has no `pnl_role`, a project role and no project, or a shared role and no split. Cost filed to the overhead project (see `set_overhead_project`) is in `overhead_*`, not `direct_*`. `*_agorot` fields are ILS only; foreign amounts are in `by_currency` minor units (cents for USD). Excluded lines stay out of the main buckets and appear only in the `excluded_*` fields. A line whose category is only a guess counts in the main buckets even when that category is kept out, and moves to `excluded_*` once the category is confirmed; a guessed loan category stays out ([0114](../decisions/0114-kept-out-guesses.md)). A loan payment with a valid three-part split counts by part: interest and escrow in the totals, the principal in `excluded_expense_*` and `excluded_count`, and the bank line's own category gets nothing. `loan_split_fallback_count` is the number of lines in the period that have a split but count whole, because a part needs review or the line carries VAT. It is 0 when none do. `count` counts lines in the P&L only, so a split line counts once and a kept-out line is in `excluded_count`, not `count`. Before decision [0099](../decisions/0099-categories-outside-pnl.md) `count` included kept-out lines; `count + excluded_count` is the old number (a loan payment that counts by part adds 1 to both). A project's shared share of each part rounds half to even. On `cash`, a supplier invoice or credit note with no cash date (unpaid) is in no field at all, not even `excluded_*` or `count`; on `invoiced` it counts by its document date ([0118](../decisions/0118-unpaid-invoices-cash-basis.md)). `groups[]` is the same list as in `list_projects` (FLOW-406).

### get_breakdown

`get_breakdown` or `get_breakdown_lines` ([0110](../decisions/0110-home-breakdown.md)). `direction` is `income` or `expense` (required). `group_by` is `category` (default), `project`, or `payer`. Each `groups` row has `projects`, the number of projects with a counted line in that group (FLOW-140; with `group_by` `category` it is the category's project count). `level` is `category` (default) or `parent` (FLOW-406, with `group_by` `category` only): by parent, a sub-category's lines count under its parent, so `key` is the parent's id and its `group` lines are its own and its sub-categories'. `totals` are the same either way, and the output's `group_by` reads `parent`. A line split between two sub-categories of one parent is one row in the parent's lines (when both parts are on one project), with `category_name` null, as for any line split across categories. `basis` defaults to the company's choice (like `get_totals`) and the output echoes it, the lines included. Omit both dates for all time; one date alone is `validation`. `project_id` (FLOW-165, with `group` or `excluded: true` and `group_by` `category`) keeps one project's lines: its own and its allocation of a shared cost, read by project as `get_pnl_statement` reads a project, so they add up to that project's category; another company's project is `not_found`.

Without `group`: output `data` is `direction`, `basis`, `group_by`, `from`, `to`, `totals[]` (`currency`, `amount_minor`, `count`), `groups[]` (`key`, `name`, `currency`, `amount_minor`, `count`, `shared`), `excluded[]` (kept-out lines, not in the totals), `excluded_groups[]` (FLOW-954; with `group_by` `category` only, else `[]`: each kept-out category's `key`, `name`, `currency`, `amount_minor`, `count`, `projects`, `loan_part`, and `account_type` / `account_name`, the balance-sheet account its lines post to, adding up to `excluded`), and `review_count`. `totals` equal `get_totals`' `income_minor` / `expense_minor`. On `cash`, an unpaid supplier invoice is left out of every row, like `get_totals`. Under `project`, `key` is a project id, `overhead`, or `unassigned`; a shared cost is split by its allocations and the project's row has `shared: true`. A null `name` means no category, payer, or project (key `none` or `unassigned`). Passing `currency`, `limit`, or `offset` here is `validation`.

With `group` (a `key` from `groups`) and `currency` (default `ILS`), or with `excluded: true` (not both): output `data.rows[]` (`transaction_id`, `part`, `description`, `supplier_name`, `project_name`, `category_name`, `doc_date`, `currency`, `amount_minor`, `shared`, and `category_id` since FLOW-954, null when a row spans two categories) newest first, and `has_more`; since FLOW-165 also `total_minor` and `count`, the whole group's total and row count whatever the page. A line's parts in one group on different projects are separate rows, each with its project and amount (FLOW-989). Since FLOW-989 also `projects[]` (`key`, `project_id`, `name`, `total_minor`, largest first): the whole group by project, read as `get_pnl_statement` with `by_project` reads it (a split line by its parts, a shared cost by its allocations); `key` is a project id, `overhead`, `unassigned`, or null for no project. It is `[]` with `project_id`, with `excluded: true`, and under `group_by` `project` or `payer`. `limit` defaults to 40, at most 100.

`amount_minor` is positive for income and for a normal expense. A loan payment with a valid split counts by part, so its rows carry `part`.

Input: `{ "direction": "expense", "group_by": "project", "from": "2026-06-01", "to": "2026-06-30" }`.

### get_profit_months

`get_profit_months(p_from, p_to, p_basis, p_project_id)` ([0129](../decisions/0129-profit-by-month.md)). The company's profit per calendar month, or one project's with `project_id` (from `list_projects`). `from` and `to` are YYYY-MM-DD, both or neither; neither runs from the first month with a line to the current month. A range of 240 calendar months or more, one date alone, or `from` after `to` is `validation`. `basis` defaults to the company's choice (like `get_totals`). A project in another company is `not_found`.

Output `data`: `basis`, `from`, `to`, `project_id`, `after_overhead` (project only, else null), `months[]` newest first, and `by_currency[]` (the months summed). Each month: `month` (`YYYY-MM`), `from` and `to` (the month cut to the range), `open` (the current month), `by_currency[]` (`currency`, `income_minor`, `expense_minor`, `profit_minor`; ILS first and always present, other currencies only in months with lines), and for a project `overhead_weighted` and `overhead_share_agorot`: its ILS share of that month's overhead, weighted by that month's project income on the same basis; 0 when the project had no income that month, null when no project had any. Without a project the months add up to `get_totals`' `by_currency` (`income_minor`, `expense_minor`, `net_profit_minor`) for the range; with one, to `get_project`'s `by_currency` for the range (income less direct and shared cost). Per-month overhead shares are rounded per month, so they need not add up to the range's share.

Input: `{ "from": "2026-07-01", "to": "2026-09-30", "basis": "cash", "project_id": "8c1a0b2e-1111-4000-8000-000000000001" }`.

## Writes · cycle 3

An open review is closed by `approve_review_item`. The card leaves לאישור. `remember` defaults to false. `user_assigned` becomes true. There is no second tap in the app.

### assign_expense

Passes the project and category into `approve_review_item` when a review is open. Otherwise `reassign_transaction`. A finished project is allowed, because `reassign_transaction` allows it. `project_id` may be left out (or null) when the category is an income category kept out of the P&L; any other category without a project is `validation` (FLOW-205).

The category kind may differ from the line's direction. The kind decides the P&L side: an outflow under an income category is a reversal and counts as negative income, and an inflow under an expense category counts as negative expense. An income-kind category needs a project unless it is off-P&L, also on an outflow. `direction` and the signed amount stay as stored. Auto-suggested categories, connector syncs, `assign_expense_split`, and loan splits still use the line's own kind. Decision [0103](../decisions/0103-reversals-across-directions.md).

Income works the same way. A filed income line keeps `pnl_role` null and gets no allocation row; the P&L reads its `project_id`, so it shows in that project's `get_project` income and `list_projects` row, and once in the company total (FLOW-109). Expenses get `pnl_role` `project` and one 100% allocation.

**A shared line (FLOW-150, [0229](../decisions/0229-unshare-line.md)).** A line split across projects (`pnl_role` `shared`, or waiting in review as an unsplit shared cost) is refused (`shared costs are split, not assigned to one project`), so a plain assign never drops a share. With `"unshare": true` its shares go and the whole line goes to `project_id` (required: no project is `validation`), as a direct cost with one 100% share. `category_id` may then be left out, and the line keeps its own; one given replaces it. Only that line moves: the other lines of the same supplier or recurring charge keep their shares, and the project P&Ls change from that line's date. A shared line split by category is refused (`line has a split by category`): its parts carry their own shares, so `split_line` moves them. An open review on the line closes as changed. On a line that is not shared, `unshare` changes nothing. Output `data` adds `"unshared": true`; undo is `kind: "reassign"` with the returned `id`, and puts the shares and the shared role back (and reopens the review).

```json
{
  "idempotency_key": "assign-20",
  "transaction_id": "22222222-2222-4000-8000-000000000020",
  "project_id": "8c1a0b2e-1111-4000-8000-000000000001",
  "category_id": "c0ffee00-1111-4000-8000-0000000000a1",
  "remember": false
}
```

Output `data` when a review closed: `{ "undo_kind": "review", "id": "11111111-1111-4000-8000-000000000010", "closed_review": true }`. The id is the review-queue id. `resolve_review` with `approved` does not return a `reassign_undo` id. When no review was open, `undo_kind` is `reassign` and `id` is that undo id.

### assign_expense_split

Splits one expense across 2 to 50 projects. Each `shares[]` row has `project_id` and either `share` (whole percent) or `amount_minor` (exact cents, FLOW-346). Percent shares must sum to 100; amount shares (every row then gives `amount_minor`) must sum to the line exactly (`parts must sum to the line`, `parts exceed the line`) and are stored to the cent. Projects must be unique, and each project must belong to the company. A finished project and a hidden category are accepted, so a late bill can still land on a sold property. The write calls `public.save_split`. Optional `category_id` sets the category the same way as `assign_expense`. Income lines are `validation`. The idempotency key compares the shares as a set, so the same shares in another order replay the stored response. Undo uses `kind: "reassign"` or `kind: "review"` like `assign_expense`, and a category that was a suggestion before the write is a suggestion again after undo.

```json
{
  "idempotency_key": "split-1",
  "transaction_id": "22222222-2222-4000-8000-000000000020",
  "category_id": "c0ffee00-1111-4000-8000-0000000000a1",
  "shares": [
    { "project_id": "8c1a0b2e-1111-4000-8000-000000000001", "share": 50 },
    { "project_id": "8c1a0b2e-1111-4000-8000-000000000002", "share": 50 }
  ]
}
```

Output `data`: `{ "undo_kind", "id", "closed_review" }` with the same meaning as `assign_expense`. A line waiting in review as an unsplit shared cost (`unallocated_shared`) is closed by the split itself: `closed_review` is true, `undo_kind` is `reassign`, and undo reopens it.

### set_expense_category

The category changes. The line's project and shares stay. An open review is closed the same way, using the row's current project.

A category of the other kind is a reversal (see `assign_expense`): it counts as negative income on an outflow and negative expense on an inflow. On a line filed to one project the role follows the new kind, as in `assign_expense`; a shared line keeps its shares.

```json
{
  "idempotency_key": "cat-20",
  "transaction_id": "22222222-2222-4000-8000-000000000020",
  "category_id": "c0ffee00-1111-4000-8000-0000000000a1"
}
```

Output `data` when a review closed: `{ "undo_kind": "review", "id": "11111111-1111-4000-8000-000000000010", "closed_review": true }`. When no review was open, `undo_kind` is `reassign` and `id` is the `reassign_undo` id.

### undo

`kind` `review` calls `reopen_review`. The card returns to לאישור, and a supplier rule this approval wrote is restored. `kind` `reassign` calls `undo_reassign`. Undo accepts only an id stored in `private.mcp_writes` for this user. Anything else is `not_found`. Undo sets `undone_at`. A row that already has `undone_at` is single-use and is `not_found`. If the current project, category, `pnl_role`, or shares differ from that snapshot, the result is `conflict` and the later edit stays. For `reassign`, `undo_reassign` then compares the whole filing (project, category, role, the provenance flags, shares and overhead) with what the filing wrote, and a difference is `conflict` with the message `line changed since`; nothing is restored (FLOW-1166). A sync that only changes `updated_at`, or that changes only the description or provider data, still undoes. The review's card comes back only when no newer card of the same line is open; otherwise the undo still succeeds (the filing comes back, `data` as always), the card this write closed stays closed and the newer one is the card in `list_review`. Returning the card to the open set makes the visit counter's `n` grow by one, and `h` does not decrease. That growth is intended. A repeated idempotency key returns the stored response.

```json
{ "idempotency_key": "undo-30", "kind": "review", "id": "11111111-1111-4000-8000-000000000010" }
```

## Ledger booking · FLOW-948, FLOW-950, FLOW-953

The ledger (decision [0208](../decisions/0208-balanced-legs-ledger.md)) resolves every posted line into signed **legs** on **accounts** that sum to 0, one of them on the bank. An assistant uses it in three steps: `list_accounts` for the account ids, `book_line` to book, `get_line_legs` to read the booking back.

### list_accounts

```json
{ "include_archived": false }
```

FLOW-152 adds per account `is_system` (one of the 12 locked system accounts; `system` says the same), `archived`, `description`, `balances` (`[{ currency, balance_minor }]`, debit positive, legs on the books only) and `categories` (`[{ id, name, hidden }]` bound to it); `type` may also be `equity` (Owner capital is equity). Archived company accounts are hidden unless `include_archived` is true, and an archived account is not `bookable`. `bookable` also covers the company's own open asset, liability and equity accounts.

The company's chart of accounts (any member, `mcp_accounts`). `accounts[]`: `id` (the `account_id` `book_line` takes), `name`, `type` (`income`, `expense`, `asset` or `liability`), `category_id` (null for a system account), `system`, `is_bank` (the one bank account every booking hits), `excluded_from_pnl`, `loan_part`, `hidden`, `bookable` (what `book_line` takes: the bank, every category account, and every asset or liability system account except Suspense and VAT control) and `posts_to` (FLOW-953, on a kept-out category's account: the balance-sheet account its legs land on; null otherwise). A category's account reads the category's **live** name, kind and P&L flag, and its stored copy follows every rename and keep-out. System accounts come first: Bank/Clearing, Loan principal (liability), Escrow (asset), Owner capital (liability), Security deposit held (liability), Transfers in transit (asset), Property (asset), Accumulated depreciation (asset, credited by depreciation; FLOW-149), Suspense, VAT control, Uncategorized income and Uncategorized expense.

**Where a kept-out row lands (FLOW-953, decision [0210](../decisions/0210-balance-sheet-accounts.md)).** A row kept out of the P&L sits on a balance-sheet account, never on an income or expense one. Each category posts to one: its own binding, else its loan part (principal to Loan principal, escrow to Escrow), else Suspense. A category is bound by its name when it is created: loan proceeds (and `כסף שהתקבל מהלוואות`) to Loan principal; owner contributions and owner distributions to Owner capital; security deposits received and returned to Security deposit held; internal transfers in and out and `העברות` to Transfers in transit; property purchase price, purchase deposits, closing & acquisition costs, capex & rehab and furniture & fixtures to Property; and a category named like one of these accounts to that account. Other kept-out categories post to Suspense. A binding moves only the legs; the P&L reads the category, so no figure moves.

### get_line_legs

```json
{ "transaction_id": "<line id>" }
```

One line's legs (any member, `mcp_line_legs`): `transaction_id`, `direction`, `line_status`, `currency`, `amount_gross`, `vat_amount`, `journal_entry` (`{ reference, version }` on a journal entry, else null; FLOW-149, FLOW-174), `legs[]` (`ordinal`, `account_id`, `account_name`, `account_type`, `category_id`, `category_name`, `is_bank`, `project_id`, `amount_minor`) and `balanced` (the legs sum to 0). `category_id` and `category_name` are the category the person sees: on a kept-out leg, which sits on a balance-sheet account such as Property, they name the category it was filed under (FLOW-953). `amount_minor` is signed: debit positive, credit negative; an income or expense leg counts as `-amount_minor` in the P&L. A pending line has no legs. A journal entry's line has no bank leg: its balance-sheet legs stand in for it (see `create_journal_entry`). Another company's line, a removed one and an unknown id are `not_found`.

### get_account_balances

```json
{ "as_of": "2025-12-31" }
```

The balance-sheet accounts' balances from the legs (any member, `mcp_account_balances`; FLOW-149, [0228](../decisions/0228-journal-entries.md)). `as_of` (YYYY-MM-DD, optional, default today) counts posted lines dated on or before it. Output `data`: `{ "as_of", "balances": [{ "account_id", "account_name", "type", "project_id", "project_name", "currency", "balance_minor" }], "book_value": [{ "project_id", "project_name", "currency", "property_minor", "accumulated_depreciation_minor", "net_book_value_minor" }] }`. `balances` covers every asset and liability account but the bank, per project and currency, non-zero only; `balance_minor` is signed like a leg (debit positive, credit negative), so an asset reads positive, and Accumulated depreciation and a liability negative. `book_value` is each project's Property balance (a purchase price, closing costs, capex: the kept-out categories bound to Property, decision [0210](../decisions/0210-balance-sheet-accounts.md)) plus its Accumulated depreciation (negative): the net book value. A line with no project sums under `project_id` null.

### book_line

```json
{ "idempotency_key": "book-1", "doc_date": "2026-10-11", "direction": "expense", "currency": "USD", "description": "A repair bill", "legs": [ { "account_id": "<bank account id>", "amount_minor": -8000 }, { "account_id": "<repairs account id>", "amount_minor": 5000, "project_id": "<project id>" }, { "account_id": "<closing account id>", "amount_minor": 3000 } ] }
```

Book a P&L line from a balanced set of ledger legs (owner or editor). This is the general ledger booking primitive. Each leg's `amount_minor` is a **signed ledger value** — debit positive, credit negative, **not** a P&L-display amount — and the legs must sum to **0**. Exactly one leg hits the **bank** account (the statement movement, which equals the line's signed total: a deposit is a positive bank leg = income, a payment a negative bank leg = expense); `direction` must match its sign. The other legs land on the caller's own **category** accounts, of either kind, or on **asset and liability** system accounts (`list_accounts` with `bookable` true).

**Balance-sheet legs (FLOW-953).** A leg on an asset or liability account stays out of profit. It is filed as a split part (or the whole line) in a **kept-out category**, so the P&L shows exactly what `split_line` with that category shows, and the leg lands on the balance-sheet account:

- A leg on a kept-out category's own account uses that category and lands on its `posts_to` account.
- A leg on Loan principal, Escrow, Owner capital, Security deposit held, Transfers in transit or Property needs **exactly one** kept-out category of the leg's side that posts there: a debit an expense category, a credit an income category. With more than one it refuses (`book_line: several kept-out categories post to this account — book the leg on one category's account`): put the leg on that category's own account instead (`posts_to` names its balance-sheet account). With none, `book_line` makes one, bound to the account, kept when the booking is undone and reused next time: for Transfers in transit the transfer category `העברות` of that side, out of the P&L and the cash view as `confirm_transfer_match` makes it; otherwise a hidden kept-out category named `<account> · ledger` (for example `Escrow · ledger`). In `list_accounts` that category's account is `system` false with `posts_to` the system account; book on the system account itself (`system` true).
- A kept-out leg follows the same sign rule as any other: opposite to the bank leg it counts toward the line; with the bank leg's sign it is a gross-up part, which needs a project.
- **Loans.** A loan principal or escrow leg does not move a loan's balance in Flow; only `attach_loan_payment` does. For a payment of a loan Flow tracks, use `attach_loan_payment`. Use `book_line` for loan money Flow does not track as a loan payment: proceeds funded at a closing, a refinance, a payoff. A line with a loan split is refused (`line has a loan split`), and a loan split attached to a booked line later decides its P&L instead of the booked parts.
- **Transfers between own accounts** are one line per bank: each line gets a bank leg and a Transfers in transit leg, and the two Transfers in transit legs net to 0. One leg on an existing line is `assign_expense` with the transfer category (`העברות`), which posts to Transfers in transit too.

**Legs to split parts (FLOW-950).** Each category leg becomes a part by its sign against the bank leg:

| Leg sign against the bank leg | Part | On a payment (bank leg negative) | On a deposit (bank leg positive) |
| --- | --- | --- | --- |
| opposite | normal (`gross_up` false): counts toward the line | an expense debit is a cost; an income debit an income reversal, which needs a project | an income credit is income; an expense credit a cost reversal, which needs a project |
| same | `gross_up` true: nets against the line, needs a project | an expense credit is a **contra** entry that reduces that category; an income credit an income item | an income debit is a contra entry; an expense debit a cost (a closing cost on loan proceeds) |

`amount_minor` of the part is the leg's absolute value. Legs on one account and project with the same sign are added together first; a normal and a gross-up part may share a category and project ([0207](../decisions/0207-gross-up-contra-effect.md) D5). The split is written by `save_line_split`, so every `split_line` rule applies with `split_line`'s messages.

**A new line** (no `transaction_id`): `doc_date` (YYYY-MM-DD), `currency` (3 letters) and `description` (1 to 120 characters) are required. One category leg makes a whole line, which must be of the line's own kind (`category kind must match the direction`); more make a split. `project_id` is the project of a category leg that names none. Output `data`: `{ "id", "direction", "undo_kind": "book_line" }`. Undo `kind: "book_line"` takes the line id and removes the booked line (and its splits, so its legs go with it) while it is still the one booked — the same amount, date and derived legs. A line edited since (a changed category or split) is `conflict`; a second undo is `not_found`.

**An existing line** (`transaction_id`): bank lines arrive by sync, and booking a new line for one would count it twice, so `book_line` books the caller's existing posted line instead. Leave `doc_date`, `currency` and `description` out: the line keeps its own (sending one is `validation`). The bank leg must equal the line's `amount_gross` exactly. A category leg with no project takes `project_id`; without it, a normal part stays on the line's project (and role) and a gross-up part takes the line's project. Legs merge by the project as sent, so a leg with no project and one naming the line's project are two parts on the same category and project (allowed since [FLOW-1360](../backlog/TASKS.md#flow-1360)). It needs at least two parts and writes the split exactly as `split_line` would; output `data`: `{ "id", "transaction_id", "direction", "parts", "write_id", "undo_kind": "line_split" }`, and undo `kind: "line_split"` with the line id restores the parts before. Refused: another company's or an unknown line (`transaction not found`), a pending line (`book_line: the line is not posted`), another direction (`book_line: direction does not match the line`), a bank leg other than the line (`book_line: the bank leg must equal the line amount`), a line with VAT (`book_line: a line with VAT is a later phase`), a loan split (`line has a loan split`), an open review other than `split_mismatch` (`line has an open review`), a line kept out of the P&L (`book_line: the line is kept out of the P&L`), a kept-out leg on a line switched into the P&L by `set_line_pnl`, which would count every part (`book_line: the line is switched into the P&L — clear set_line_pnl first`), and one category part (`book_line: one category leg on an existing line — use assign_expense`).

**Worked example: a property-tax wire.** A payment of 1,398.71 covers a 2,000.00 build cost on project Beta and the tax bill on project Alpha: a 249.48 property-tax charge and an 850.77 property-tax credit. After a sync the wire is one bank line of `-139871`.

```json
{ "idempotency_key": "wire-1", "transaction_id": "<wire line id>", "direction": "expense", "legs": [
  { "account_id": "<bank account id>", "amount_minor": -139871 },
  { "account_id": "<build account id>", "amount_minor": 200000, "project_id": "<beta id>" },
  { "account_id": "<property taxes account id>", "amount_minor": 24948, "project_id": "<alpha id>" },
  { "account_id": "<property taxes account id>", "amount_minor": -85077, "project_id": "<alpha id>" } ] }
```

The legs sum to 0 (`-139871 + 200000 + 24948 - 85077`). The two debits are normal parts (Build 200000 on Beta, Property taxes 24948 on Alpha); the property-tax credit has the bank leg's sign, so it is a gross-up part of 85077, a contra entry. The P&L shows Build `-2,000.00` on Beta and Property taxes `+601.29` on Alpha (`-249.48 + 850.77`), and `get_line_legs` reads back four legs with `balanced` true.

**Worked example: a closing wire (FLOW-953).** The purchase of a house on project Oak closes for 300,000.00. The buyer also pays 4,500.00 of closing costs and 1,200.00 of property tax for the rest of the year, the seller credits 800.00 of property tax, and the lender funds 240,000.00 at closing. The buyer wires the rest, 64,900.00, which arrives by sync as one bank line of `-6490000`.

```json
{ "idempotency_key": "close-1", "transaction_id": "<wire line id>", "direction": "expense", "legs": [
  { "account_id": "<bank account id>", "amount_minor": -6490000 },
  { "account_id": "<Property purchase price account id>", "amount_minor": 30000000, "project_id": "<oak id>" },
  { "account_id": "<closing costs account id>", "amount_minor": 450000, "project_id": "<oak id>" },
  { "account_id": "<property taxes account id>", "amount_minor": 120000, "project_id": "<oak id>" },
  { "account_id": "<property taxes account id>", "amount_minor": -80000, "project_id": "<oak id>" },
  { "account_id": "<Loan principal account id>", "amount_minor": -24000000, "project_id": "<oak id>" } ] }
```

The price is booked on the kept-out category's own account, Property purchase price, which posts to Property (an asset): a company usually has several kept-out expense categories on Property (purchase price, closing & acquisition costs, capex & rehab), so a leg on Property itself would be refused as ambiguous. The loan credits Loan principal (a liability) directly: the one kept-out income category there (loan proceeds) takes it. Both stay out of profit, so the P&L moves by the costs only: Closing costs `-4,500.00` and Property taxes `-400.00` (`-1,200.00 + 800.00`, the credit a contra part). `get_line_legs` reads back six balanced legs, the price on Property and the loan on Loan principal. Two more shapes:

- A **refinance** deposit of 71,000.00: Loan principal `-50000000` (the new loan, a normal part), Loan principal `+42000000` (the old loan paid off), closing costs `+600000` and Escrow `+300000`. The last three have the bank leg's sign, so they are gross-up parts and need a project (`project_id`). Only the closing costs reach profit.
- A **mortgage payment** of 3,200.00 on a loan Flow does not track: interest `+210000` (in the P&L), Escrow `+50000` and Loan principal `+60000`. Only the interest reaches profit.

Either way the server checks that the legs it derived equal the request, per account, project and sign (a kept-out leg on the balance-sheet account it posts to), and **refuses rather than mis-books** (`book_line: could not represent the legs in the ledger`). A refusal of the arguments is `validation` with `detail`, the field that failed: `legs: legs must balance to 0`, `legs.1.account_id: ...`, `doc_date: not taken with transaction_id (the line keeps its own)`. Other refusals: `legs do not balance`, `exactly one bank leg is required`, `at least one category leg is required`, `the bank leg sign must match the direction`, `book_line: a VAT leg is a later phase` (a leg on VAT control), `book_line: unsupported account — use a category account or a balance-sheet account` (Suspense and the Uncategorized accounts) and `book_line: no kept-out category posts to this account` (the name of the category `book_line` would make is taken by a category counted in the P&L or bound elsewhere). Legs carry no currency: a booking is in the line's one currency, and a leg with a `currency` is `validation`. A leg on another company's account is `The write was refused.`, which does not say whether that account exists.

**The owner reviews what an assistant books (FLOW-955).** A `book_line` or `split_line` write waits in the app's לאישור as "✦ בדיקת פקודת יומן של Jev" while the line is still as the write left it: the proposed entry, אישור (keeps it, `approve_jev_booking`) and ביטול (takes it back through the same branch as `undo`, `undo_jev_booking`; the line returns to its normal assignment). Nothing changes for the tools: the write, its response and its `undo` are as before, and a write the owner approved can still be undone through `undo`. The app books a line itself through `save_line_journal` (the composer, פקודת יומן · עריכה), with `book_line`'s rules; it is a person's booking, so it does not wait for review. Writes made before this change count as reviewed.

## Prepaid schedules and the books-closed date · FLOW-155, FLOW-156

A payment made up front (a year of insurance) is spread over months. Rules for the eight prepaid and closed-date tools (`leave_held_change` has its own section below):

- A posted month is a normal journal entry: a debit to the expense category on the project, a credit to the Prepaid expenses asset account (reference `prepaid:<schedule>:<seq>`). It moves no cash, so no cash view and no bank total changes. Planned months are not on the books and are in no report.
- A daily job posts every planned month that is due; a re-run posts nothing. Create, refund, update and end also post what is already due at once, so a start month in the past backfills with the original dates.
- The total is split over the months rounded to the minor unit; the last month takes the rest (262,100 over 12 is 11 months of 21,842 and one of 21,838). Planned months always add up to what remains (total less posted less refunds).
- The payment line is filed to a hidden kept-out category bound to the prepaid account. A part of the line (`amount_minor` below the line) splits it; the previous coding is kept so delete and undo restore it.
- The books-closed date blocks adding, changing or removing a posted month dated on or before it (`refused`, `the books are closed through YYYY-MM-DD`). It guards the prepaid tools only for now.
- A held line is locked against every other writer: recategorizing, re-projecting, splitting, switching it in or out of the P&L, removing or deleting a schedule's payment line or refund line is refused (`the line is in a prepaid schedule`), and so is deleting a posted month's entry (`the entry belongs to a prepaid schedule`). Change it through the prepaid tools (update, end, delete). A bank sync that removes or voids the payment line is not refused: the schedule ends there, with `ended_by` `payment_removed` (the planned months are dropped and nothing is written to the ledger). The payment's own lines leave the books with it, while the posted months stay expensed against a payment that was removed until the schedule is deleted; `remaining_minor` is not a balance for such a schedule. To clear the posted months, delete the schedule (`delete_prepaid_schedule`); that is refused while a posted month is in a closed period. It stays ended if the line comes back; delete it and create a new one if the payment is real again. A void or removal the sync holds in a closed month ends it only once the next sync applies it ([FLOW-1166](../backlog/tasks/FLOW-1166.md)).
- Writes need owner or editor, an `idempotency_key`, and return an `undo_kind`. Reads: any member. Another company's schedule is refused as `The write was refused.`; another company's line as `transaction not found`.

### create_prepaid_schedule

```json
{ "idempotency_key": "pre-1", "transaction_id": "<payment line>", "expense_category_id": "<category>", "project_id": "<optional project>", "start_month": "2026-01", "months": 12, "amount_minor": 262100, "day_of_month": 1, "prepaid_account_id": "<optional asset account>", "description": "Example Insurance Co, Maple house" }
```

`start_month` is `YYYY-MM` (a real month), `months` 1 to 120, `day_of_month` 1 to 28 (default the line's day), `amount_minor` a positive integer in minor units, at most the line (default the whole line). `prepaid_account_id` defaults to the account named Prepaid expenses (made when missing). Refused: `transaction not found`, `the line is not an expense`, `the line is not posted`, `the line is a journal entry`, `the line is in another currency`, `a line with VAT can't be prepaid yet`, `the line is switched into the P&L`, `the line is already in a prepaid schedule`, `line is already split`, `line has a loan split`, `amount is above the line`, `the category must be an expense category counted in the P&L`, `category not found`, `the prepaid account must be an asset account`, `the books are closed through YYYY-MM-DD`. Output `data`: `{ "schedule_id", "prepaid_account_id", "prepaid_category_id", "total_minor", "rows", "posted_count", "remaining_minor", "undo_kind": "prepaid_create" }`. Undo `prepaid_create` takes the schedule id: it removes the schedule and its entries and restores the line, while it reads as written (else `conflict`); it obeys the books-closed date too.

### list_prepaid_schedules

```json
{ "status": "active" }
```

`status` (optional) is `active`, `completed` or `ended`. Output `data`: `{ "books_closed_through": "YYYY-MM-DD" | null, "schedules": [{ "schedule_id", "transaction_id", "description", "project_id", "project_name", "expense_category_id", "expense_category_name", "currency", "total_minor", "posted_minor", "refunded_minor", "remaining_minor", "months", "months_posted", "next_date", "status", "ended_on", "end_mode", "ended_by" }] }`. `ended_by` says why an ended schedule ended: `person` (`end_prepaid_schedule`) or `payment_removed` (its payment line was removed); `null` when it is not ended or ended before 2026-11-13.

### get_prepaid_schedule

```json
{ "id": "<schedule id>" }
```

The schedule fields as listed, plus `rows` (`seq`, `due_date`, `amount_minor`, `kind` `amortization` or `end_expense`, `status` `posted` or `planned`, `entry_id`) and `refunds` (`transaction_id`, `amount_minor`). Unknown or another company's: `not_found`.

### attach_prepaid_refund

```json
{ "idempotency_key": "pre-2", "schedule_id": "<schedule id>", "transaction_id": "<refund line>", "amount_minor": 139703 }
```

The refund line (a posted income line) is filed to the prepaid category, whole or split when `amount_minor` is below the line (default the whole line, at most what remains). The planned months are spread again over the months left. Refused: `transaction not found`, `the line is not income`, `the line is not posted`, `the line is a journal entry`, `the line is in another currency`, `a line with VAT can't be prepaid yet`, `the line is switched into the P&L`, `the line is already in a prepaid schedule`, `line is already split`, `line has a loan split`, `amount is above the line`, `amount is above what remains`, `the schedule is not active`, `the books are closed through YYYY-MM-DD`. Output `data`: the schedule with `rows` and `undo_kind: "prepaid_refund"`.

### update_prepaid_schedule

```json
{ "idempotency_key": "pre-3", "schedule_id": "<schedule id>", "months": 24, "expense_category_id": "<optional>", "project_id": "<optional>" }
```

At least one of `months` (the new total, above the months already posted), `expense_category_id`, `project_id`. Only planned months change. It cannot clear the project: a `null` field is left as it is. Refused: `months must be above the months posted`, `the schedule is not active`, `the category must be an expense category counted in the P&L`, `category not found`, `nothing to change`. Output `data`: the schedule with `rows` and `undo_kind: "prepaid_update"`.

### end_prepaid_schedule

```json
{ "idempotency_key": "pre-4", "schedule_id": "<schedule id>", "from_month": "2026-07", "remaining": "expense" }
```

Drops the planned months from `from_month` (`YYYY-MM`). `remaining` `expense` books what is left as one last expense in `from_month` (on the schedule's day, posted now if due); `keep` leaves it on the Prepaid account. The schedule becomes `ended`, with `ended_by` `person`. It never removes a posted month. Refused: `the schedule is not active` (ended or completed, so a second end too), `from_month is before the last posted month`, `the books are closed through YYYY-MM-DD`. Output `data`: the schedule with `rows` and `undo_kind: "prepaid_end"`.

### delete_prepaid_schedule

```json
{ "idempotency_key": "pre-5", "schedule_id": "<schedule id>" }
```

Removes every posted entry and the schedule, and restores the payment and refund lines' coding. Refused: `the books are closed through YYYY-MM-DD` when a posted month is on or before the books-closed date. Output `data`: `{ "schedule_id", "undo_kind": "prepaid_delete" }`.

### set_books_closed_through

```json
{ "idempotency_key": "close-1", "date": "2026-03-31" }
{ "idempotency_key": "open-1", "date": "2026-02-28", "reason": "Example late bank fee for March" }
```

Owner only. Moving the date back, or `null`, reopens closed months and needs `reason` (3 to 200 characters; a shorter or longer one is `validation`), kept in the audit trail; a reused `idempotency_key` with another reason is `conflict` ([FLOW-1383](../decisions/0272-audit-trail.md)); on a close it is optional. Refused without one: `a reason is required to reopen closed books`. `date` is `YYYY-MM-DD`, or `null` to open the books. A setting that would move a figure on or before the date is refused while it is set (`set_cash_basis`, `set_category_pnl`, `set_category_cash`, `set_category_account`, `set_overhead_project`, `set_category_rehab`: `the books are closed through YYYY-MM-DD: this setting changes them`, FLOW-1170, FLOW-863). Refused: `only the owner can close the books`, `the date is after today`, `post the due prepaid rows first`, `a due depreciation month is not posted yet: the daily job posts it at 00:47 UTC`, `approve the open review lines first` (a line the new date would close is still open in `list_review`; a `closed_month_change` item does not count). Output `data`: `{ "books_closed_through", "previous", "reason" (only when given), "undo_kind": "books_closed" }`; undo `books_closed` takes the company id and puts the previous date back while it reads as written.

### leave_held_change

```json
{ "idempotency_key": "held-1", "transaction_id": "<line with a closed_month_change item>" }
```

[FLOW-1166](../backlog/tasks/FLOW-1166.md). Owner or editor. Keeps a line in the closed period as it is: the held bank change becomes left and the line's `closed_month_change` item is approved. The same change does not open the item again; a different change from a later sync does. A left change stays set aside, also after the closed date moves back: the next sync does not apply it, and the provider sending the same change again does not bring it in either ([FLOW-1197](../backlog/tasks/FLOW-1197.md)). A different change the provider sends later is applied as usual and replaces the left one. To take the change instead, undo the leave first (`undo` `held_change_left`, which puts it back to held), then move the closed date back with `set_books_closed_through`: the next sync applies it. Refused: `review item not found` (no held change on the line, another company's line, or a review id in place of the line's). Output `data`: `{ "transaction_id", "review_id", "state": "left", "undo_kind": "held_change_left" }`; undo `held_change_left` takes the line's id and puts the change back to held with its item open, while the change still reads as left (`conflict` once a newer change replaced it).

## Bank reconciliation · FLOW-1387

Decision [0276](../decisions/0276-bank-reconciliation.md). A Mercury account's statement: `bank_account_id` is an account id from `list_bank_connections`. Writes need owner or editor and an `idempotency_key`; reads any member. A finished statement locks its cleared lines' money against a person (`the line is reconciled`); their category and project stay free, and a bank sync's later change shows in `changed_since`.

Transfer legs (FLOW-1440, decision [0284](../decisions/0284-transfer-legs-reconcile.md)): a transfer between two of the company's synced accounts (an own-account or treasury transfer, a card autopay) is not in the books, but the bank statement shows it. Its posted leg on each account is a statement line with `transfer: true` and its id in `transaction_id`. It clears, unclears and undoes like a ledger line and never touches profit and loss. A leg the bank voids shows in `changed_since` with `removed: true`.

### start_reconciliation

```json
{ "idempotency_key": "rec-1", "bank_account_id": "<account id>", "statement_date": "2026-03-31", "ending_balance_minor": 350000, "opening_balance_minor": 100000, "clear_all": true }
```

`opening_balance_minor` is required for the account's first statement and is the previous statement's ending balance afterwards. `clear_all` (default true) clears every line on the statement. Refused: `bank account not found`, `a reconciliation of this account is open`, `the statement date is after today`, `the statement date is not after the last reconciliation`, `the first reconciliation needs opening_balance_minor`, `opening_balance_minor must be the last reconciliation's ending balance`. Output `data`: the reconciliation (`reconciliation_id`, `bank_account_id`, `currency`, `statement_date`, `status`, `opening_balance_minor`, `cleared_minor`, `cleared_count`, `ending_balance_minor`, `difference_minor`, `finished_at`, `finished_by_name`, `changed_since`, `created_at`) and `undo_kind` `reconcile_start`.

### clear_reconciliation_lines

```json
{ "idempotency_key": "rec-2", "reconciliation_id": "<id>", "transaction_ids": ["<line>"], "cleared": false }
```

Refused: `reconciliation not found`, `the reconciliation is finished`, `a line is not on this account's statement`. Undo `reconcile_clear`.

### set_reconciliation

```json
{ "idempotency_key": "rec-3", "reconciliation_id": "<id>", "action": "reopen", "reason": "Example bank corrected a fee" }
```

`action` `finish` (refused while `difference_minor` is not 0: `the reconciliation does not balance`), `reopen` (the latest finished statement only, `reason` 3 to 200 characters required: `reopen the later reconciliation first`) or `delete` (an open one). Undo `reconcile_finish`, `reconcile_reopen` or `reconcile_delete`.

### list_reconciliations

```json
{ "bank_account_id": "<optional>" }
```

`reconciliations[]` and `unreconciled_before_last[]` (lines and transfer legs on or before an account's last finished statement that no statement cleared).

### get_reconciliation

```json
{ "reconciliation_id": "<id>", "limit": 2000, "offset": 0, "uncleared_only": false }
```

The reconciliation with `lines[]` (`transaction_id`, `cash_date`, `amount_minor`, `description`, `cleared`; `transfer: true` on a transfer leg), by cash date, at most `limit` (1 to 2000, default 2000), and `lines_truncated` (more follow; the summary figures count every line). FLOW-1396: `offset` pages on (the next page starts at `offset` plus the lines got), and `uncleared_only: true` leaves out the lines already cleared on this statement. All three are optional. FLOW-1452: with `uncleared_only: true` a line carries no `cleared` (none is), and a later page (`offset` above 0) carries only `reconciliation_id`, `status`, `lines`, `lines_truncated` and, when it is not empty, `changed_since`; read `offset` 0 for the other figures. `not_found` for another company's or an unknown id.

## Accounting statements · FLOW-1386

Decision [0275](../decisions/0275-ledger-reports.md). MCP only; any member reads. Every report reads the ledger legs of posted lines that are not removed, by each line's date (as `get_balance_sheet`), per currency, never converted. `debit_minor` and `credit_minor` are both positive. A report narrowed to one project can read unbalanced when a journal entry spans projects.

### get_trial_balance

```json
{ "as_of": "2026-06-30", "year_start": "2026-01-01", "project_id": "<optional>" }
```

Per currency: `accounts[]` (`account_id`, `name`, `type`, `debit_minor`, `credit_minor`; balance-sheet accounts from the start, income and expense from `year_start`, default 1 January of `as_of`'s year), a `Retained earnings (prior periods)` line for the P&L before `year_start`, `total_debit_minor`, `total_credit_minor`, `balanced`.

### get_general_ledger

```json
{ "from": "2026-01-01", "to": "2026-06-30", "account_id": "<optional>", "project_id": "<optional>", "currency": "USD", "limit": 100, "offset": 0 }
```

Without `account_id`: `accounts[]` per currency with `opening_minor`, `debit_minor`, `credit_minor`, `closing_minor` (debit positive) and `lines`. With it: `account`, `opening[]` per currency and `lines[]` oldest first (`date`, `transaction_id`, `description`, `reference`, `project_id`, `project_name`, `currency`, `debit_minor`, `credit_minor`, `balance_minor` running), `has_more`, `limit` (1 to 500), `offset`. An unknown account is `not_found`.

### get_journal

```json
{ "from": "2026-01-01", "to": "2026-01-31", "project_id": "<optional>", "limit": 50, "offset": 0 }
```

`entries[]` oldest first: `transaction_id`, `date`, `currency`, `description`, `source`, `kind` (`journal_entry`, `bank` or `other`), `reference`, `legs[]` (`account_id`, `account_name`, `account_type`, `project_id`, `debit_minor`, `credit_minor`), `balanced`; `has_more`, `limit` (1 to 200), `offset`.

### get_cash_flow_statement

```json
{ "from": "2026-01-01", "to": "2026-06-30", "project_id": "<optional>" }
```

The indirect method, per currency: `net_income_minor`, `depreciation_minor` (added back), `operating`, `investing` and `financing` (`total_minor`, `changes[]` of `{ account_id, name, amount_minor }`: an account's change as its cash effect), `net_change_minor`, `cash_opening_minor`, `cash_change_minor`, `cash_closing_minor` (the bank accounts) and `reconciles`.

### get_depreciation_schedule

```json
{ "year": 2026, "project_id": "<optional>" }
```

The fixed assets' year ([FLOW-1385](../decisions/0274-depreciation.md)): `assets[]` (cost, `accumulated_start_minor`, `depreciation_minor` with `posted_minor`, `planned_minor` and `prior_minor`, `accumulated_end_minor`, `net_book_value_end_minor`), `by_project[]` (for Schedule E) and `placed_in_service_this_year[]` (for Form 4562).

### get_pnl_comparison

```json
{ "from": "2026-01-01", "to": "2026-03-31", "compare": "previous_year", "project_id": "<optional>", "basis": "cash" }
```

`compare` is `previous_period` (the same number of days just before `from`), `previous_year` (the same dates a year earlier) or `months` (one column per month, at most 24). From `get_pnl_statement`'s numbers. Output: `previous_from` and `previous_to`, and per currency `income`, `expense`, `net` and `lines[]` (per category), each `{ current_minor, previous_minor, change_minor, change_percent }`; for `months`, `months[]` and arrays of values per month.

### get_balance_sheet_comparison

```json
{ "as_of": "2026-06-30", "compare_as_of": "2025-12-31", "project_id": "<optional>" }
```

From `get_balance_sheet`'s numbers: per currency `totals` (assets, liabilities, equity, retained_earnings) and `accounts[]` (section, account_id, name), each `{ current_minor, previous_minor, change_minor, change_percent }`.

## Fixed assets and depreciation · FLOW-1385

Decision [0274](../decisions/0274-depreciation.md). A fixed asset depreciates itself by the US tax schedules (IRS Pub 946): `residential_rental` (27.5 years) and `nonresidential_real` (39 years), straight-line mid-month; `macrs_3`, `macrs_5`, `macrs_7` (200% declining balance) and `macrs_15` (150%), half-year; `straight_line` with `recovery_years` (1 to 50, whole or half years) and an optional `salvage_minor`. Each month is a journal entry dated the month's last day: the expense category (default `Depreciation`) on the asset's project, to Accumulated depreciation. A daily job posts each month when due; a write posts what is already due. The months add up to the depreciable basis (cost less land less salvage) to the cent. A posted month is locked (`the entry belongs to a depreciation schedule`); nothing posts, changes or goes on or before the books-closed date, and a close waits for the due months (`a due depreciation month is not posted yet: the daily job posts it at 00:47 UTC`). Writes need owner or editor and an `idempotency_key`; reads any member.

### create_fixed_asset

```json
{ "idempotency_key": "fa-1", "name": "Example Maple House building", "asset_class": "residential_rental", "placed_in_service": "2025-01-15", "cost_basis_minor": 30000000, "land_minor": 5000000, "project_id": "<property>", "prior_depreciation_minor": 871212, "prior_through": "2025-12-31" }
```

Optional: `project_id`, `land_minor`, `salvage_minor` (straight_line only), `recovery_years` (straight_line only, required there), `expense_category_id` (an expense category counted in the P&L), `prior_depreciation_minor` with `prior_through` (both or neither: depreciation already booked through that month; `prior_through` is kept as the month's last day, FLOW-1389; those months post nothing), `currency` (default the company's base currency), `description`. `placed_in_service` is from 1950-01-01 (earlier is a validation error). Refused: `placed_in_service is after today`, `land and salvage must be below the cost basis`, `salvage is only for straight_line`, `prior_through is before placed_in_service`, `prior_through is before the first month of depreciation`, `prior depreciation is above the depreciable basis`, `project not found`, `the category must be an expense category counted in the P&L`, `the books are closed through YYYY-MM-DD`. Output `data`: the asset (below) and `undo_kind` `fixed_asset_create`.

The asset: `{ "asset_id", "name", "description", "project_id", "project_name", "asset_class", "method", "recovery_years", "placed_in_service", "currency", "cost_basis_minor", "land_minor", "salvage_minor", "depreciable_minor", "expense_category_id", "expense_category_name", "accum_account_id", "prior_depreciation_minor", "prior_through", "posted_minor", "planned_minor", "accumulated_minor", "net_book_value_minor", "months_posted", "next_date", "last_period", "status", "disposed_on", "disposal_kind", "disposal_proceeds_minor", "created_at", "unadopted_manual_minor" }`; `status` is `active`, `fully_depreciated` or `disposed`. The three `disposal` fields are null on an asset that is not disposed. `list_fixed_assets` gives them only on a disposed asset, and `get_fixed_asset` never (they are in its `disposal`) (FLOW-1452).

### update_fixed_asset

```json
{ "idempotency_key": "fa-2", "asset_id": "<asset>", "changes": { "cost_basis_minor": 32000000 } }
```

`changes` takes `name`, `description`, `project_id`, `cost_basis_minor`, `land_minor`, `salvage_minor`, `recovery_years`, `expense_category_id`, `prior_depreciation_minor`, `prior_through`, and, while no month is posted, `asset_class` and `placed_in_service`. Posted months stay; the rest is spread again. Refused: `asset not found`, `the asset is disposed`, `depreciation is already posted`, `depreciation is already posted through prior_through`, `depreciation already posted is above the new basis`, `every month is posted: add the change as its own asset`, and create's refusals. Undo `fixed_asset_update`.

### dispose_fixed_asset

```json
{ "idempotency_key": "fa-3", "asset_id": "<asset>", "disposed_on": "2026-06-30", "kind": "sold", "proceeds_minor": 150000 }
```

Stops the schedule in the month of disposal (half the month for the mid-month classes, half the year's for MACRS, none in its first year). Months after it go, with their entries. It does not book the sale. Output `data`: the asset, `disposal` `{ "disposed_on", "kind", "proceeds_minor", "depreciation_taken_minor", "adjusted_basis_minor", "gain_minor", "recapture_kind", "recapture_minor" }` (`recapture_kind` `unrecaptured_section_1250` for real property, `section_1245` otherwise) and `undo_kind` `fixed_asset_dispose`.

### delete_fixed_asset

```json
{ "idempotency_key": "fa-4", "asset_id": "<asset>" }
```

Removes the asset and every posted entry. Output `data`: `{ "asset_id", "entries_removed", "undo_kind": "fixed_asset_delete" }`; undo creates it again and posts the due months.

### list_fixed_assets

```json
{ "status": "active", "project_id": "<optional>" }
```

Output `data`: `{ "assets" }`.

### get_fixed_asset

```json
{ "asset_id": "<asset>", "rows": "all" }
```

The asset with `rows` (`due_date`, the last day of the row's month; `amount_minor`; `state` `posted`, `planned` or `prior`, `prior` being depreciation booked before Flow posted; `entry_id`), in month order, and `disposal` (null until disposed). With `rows: "planned"` a row is `due_date` and `amount_minor` alone, as every row is planned and has no entry (FLOW-1452). FLOW-1396: `rows` is optional: `all` (default, every month), `planned` (only the months not posted yet) or `none` (no `rows`). `not_found` for another company's or an unknown id.

## Audit trail · FLOW-1383

Decision [0272](../decisions/0272-audit-trail.md). Every change to the books is logged: by whom (`actor_kind` `user` for the app, `mcp` for a token with `source` `mcp:<credential id>`, `system` for the bank sync, a scheduled job or a migration, with `source` such as `service_role` or `pg_cron`), when, and from which value to which. An update keeps only the changed columns (`old_values`, `new_values`); an insert the whole new row; a delete the whole old row. Encrypted keys are never stored. The log is append-only for every role, kept 7 years (also after the company is deleted), and sealed every 5 minutes into a sha256 chain per company. Reads: the owner or an editor; a viewer is refused ([FLOW-868](../backlog/tasks/FLOW-868.md)). Rows logged before 2026-12-02 have no values.

Each entry: `{ "id", "at", "actor_kind", "actor_id", "actor_name", "source", "action", "entity", "entity_id", "reason", "closed_period", "old_values", "new_values", "sealed", "chain_seq" }`. `get_record_history` leaves out `sealed`: `chain_seq` is null until the entry is sealed (FLOW-1452).

### get_audit_log

```json
{ "entity": "transactions", "entity_id": "<optional row id>", "actor_kind": "system", "action": "update", "from": "2026-11-01", "to": "2026-11-30", "limit": 50, "offset": 0 }
```

Every filter is optional. `from` and `to` are the day of the change (UTC), inclusive. `limit` 1 to 200 (default 50). Output `data`: `{ "entries", "has_more", "limit", "offset" }`, newest first.

### get_record_history

```json
{ "transaction_id": "<line id>", "limit": 200, "newest_first": false, "offset": 0 }
```

The line and every row that points at it (split and loan parts, its journal entry, files, notes, invoice links, transfer matches, review rows), oldest first. `limit` 1 to 1000. FLOW-1396: `newest_first: true` answers the newest entries first, and `offset` pages on, so the newest changes of a long history are reachable; both are optional. Output `data`: `{ "entries", "truncated" }`. `not_found` for another company's line or an id with no history.

### verify_audit_trail

```json
{}
```

Recomputes the company's chain. Output `data`: `{ "ok", "checked", "first_seq", "last_seq", "unsealed", "first_bad_seq", "first_bad_id", "company_id" }`. `ok` false means an entry was changed or removed outside the app: tell the owner at once.

### get_changes_after_close

```json
{ "limit": 50, "offset": 0 }
```

Writes to rows dated on or before the books-closed date at the time (`closed_period` true), and every move of the books-closed date (entity `companies`, with the reason of a reopen), newest first. Output `data`: `{ "books_closed_through", "entries", "has_more", "limit", "offset" }`.

### reverse_journal_entry

```json
{ "idempotency_key": "rev-1", "journal_entry_id": "<entry line id>", "date": "2026-02-01", "reason": "Example booked on the wrong property" }
```

Owner or editor. Posts the entry's legs with the opposite sign as a new journal entry on `date` (default today, after the books-closed date), so the two net to zero; the original stays. The reversal keeps the original's direction (a reversed expense is a negative expense). Its description is `Reversal: ` and the original's, its reference `REV ` and the original's. One reversal per entry; while it stands, the original cannot be undone, deleted or changed (`the entry is reversed: undo the reversal first`). Refused: `transaction not found`, `not a journal entry`, `the entry belongs to a prepaid schedule`, `the entry is already reversed`, and `create_journal_entry`'s refusals (`the books are closed through YYYY-MM-DD`). Output `data`: `create_journal_entry`'s fields for the new entry plus `{ "reverses_id", "reason", "undo_kind": "journal_entry" }`; undo `journal_entry` takes the reversal's id.

## Lines from the add sheet · FLOW-369

### create_journal_entry

```json
{
  "idempotency_key": "je-2025-house",
  "doc_date": "2025-12-31",
  "currency": "USD",
  "description": "Depreciation 2025",
  "reference": "JE 1",
  "legs": [
    { "account_id": "<depreciation category account>", "amount_minor": 500000, "project_id": "<project id>" },
    { "account_id": "<Accumulated depreciation>", "amount_minor": -500000, "project_id": "<project id>" }
  ]
}
```

An entry that moves no money (owner or editor; FLOW-149, [0228](../decisions/0228-journal-entries.md)), such as a property's yearly depreciation from the tax books. `legs` is 2 to 50 legs, signed as in `book_line` (debit positive, credit negative), summing to 0, with **no bank leg** (`refused` / `a journal entry has no bank leg`). Each leg's `account_id` is from `list_accounts`; `project_id` is optional.

- **A leg on a category counted in the P&L** is booked with `book_line`'s rules and messages: one such leg makes a whole line of its kind (an expense debit is an expense line; one expense leg credited alone is `category kind must match the direction`), more make a split, and each part counts in its project's P&L. At least one leg must be in the P&L (`a journal entry needs a leg in the P&L`), and those legs must not net to 0 (`a journal entry must change the P&L`).
- **The other legs** sit on balance-sheet accounts, carried per project: any asset or liability system account but Suspense and VAT control (Accumulated depreciation, Property, Owner capital, …), or a kept-out category's account, which lands on its `posts_to`. A kept-out category whose `posts_to` is Suspense (it has no balance-sheet binding) is `refused` / `the category posts to Suspense` (FLOW-151): bind it first with `set_category_account`, or book the system account itself. Suspense, VAT control, the Uncategorized accounts are `refused` / `a journal entry takes category and balance-sheet accounts`; another company's account or an unknown one `The write was refused.` (as in `book_line`, so nothing says whether it exists); another company's project `project not found`.

`doc_date` decides the month it counts in, on either basis; `currency` is 3 letters; `description` is 1 to 120 characters and `reference` (optional) 1 to 60, such as the accounting system's entry number. A malformed argument is `validation` with `detail`, as `book_line`'s (for example `legs: legs must balance to 0`).

The entry is a line of its own:
- It counts in the P&L (`get_totals`, `get_project`, `list_projects`, the breakdowns) of its projects and month, on either basis. An income entry (its P&L legs net to a credit, such as a forfeited deposit applied as rent) counts too: its line is an `invoice_receipt`, the document kind income counts by on both bases; an expense entry's line is `other` (FLOW-151, [0231](../decisions/0231-journal-income-category-account.md)).
- It stays out of every cash view (`get_cash_months`, `get_cash_lines`, cash flow): the line is kept out of the cash view, and it never pairs with an invoice.
- It never waits for review, and Jev's booking review does not list it.
- It is fixed: no other tool changes its category, project, amount, date, split, loan split, shares, P&L or cash flag (`refused` / `journal entry is fixed`), and a category it uses cannot be deleted for the same reason. Its description, note and files stay editable. `update_journal_entry` corrects it in place (FLOW-174, below).
- `get_expense` names it in `journal_entry` (`{ reference, version }`, null on any other line); `get_line_legs` shows its legs (no bank leg; the balance-sheet legs in its place); `get_account_balances` sums them per project.

Output `data`: `{ "id", "doc_date", "currency", "description", "reference", "pnl_minor", "legs": [{ "account_id", "project_id", "amount_minor", "in_pnl" }], "version": "1", "undo_kind": "journal_entry" }`; `pnl_minor` is its effect on the P&L, signed (an expense negative). Undo `kind: "journal_entry"` takes the line id and removes the entry, its parts and its legs while it reads as written; otherwise `conflict` (after an `update_journal_entry`, undo the updates first), and a second undo is `not_found`.

### update_journal_entry

```json
{
  "idempotency_key": "je-fix-1",
  "journal_entry_id": "<the entry's line id>",
  "expected_version": "1",
  "reason": "plug moved to furniture",
  "legs": [
    { "account_id": "<depreciation category account>", "amount_minor": 500000, "project_id": "<project id>" },
    { "account_id": "<furniture category account>", "amount_minor": 10000, "project_id": "<project id>" },
    { "account_id": "<Accumulated depreciation>", "amount_minor": -510000, "project_id": "<project id>" }
  ]
}
```

Corrects a posted journal entry in place (owner or editor, also for an entry another member wrote; FLOW-174, [0234](../decisions/0234-journal-entry-update.md)). The entry keeps its id, its notes, files and thread, and its place in every report; only its legs and fields change. `expected_version` is the `journal_entry.version` that `get_line_legs` or `get_expense` gave (a string); `reason` (required, 1 to 200 characters) says why. Optional, and kept as they are when left out: `doc_date`, `description` (1 to 120), `reference` (1 to 60, or `null` to clear it) and `legs`, which **replaces every leg** with exactly `create_journal_entry`'s rules and messages (2 to 50, signed, summing to 0, no bank leg, not Suspense or VAT control, no archived account, P&L legs that do not net to 0). The currency stays the entry's.

Refused:

| Message | When |
| --- | --- |
| `validation` (code, with `detail`) | a malformed argument, a blank `reason`, legs that do not sum to 0 |
| `entry changed` | `expected_version` is not the current version |
| `not a journal entry` | the id is a bank line or a manual line |
| `the entry belongs to a prepaid schedule` | a prepaid month's entry: change it with the prepaid tools |
| `the books are closed through YYYY-MM-DD` | the old or the new `doc_date` is on or before `set_books_closed_through`'s date |
| `create_journal_entry`'s messages | the legs break one of its rules |
| `transaction not found` | another company's entry, or an unknown id |
| `forbidden` (code) | a viewer, or a read-only token |

The ledger legs and every balance read (`get_account_balances`, `get_balance_sheet`, `get_account_lines`, the P&L) show the new version at once: the P&L moves by the difference of the P&L legs only, and the entry stays out of every cash view. The version it replaces is kept (`get_journal_entry_history`).

Output `data`: `{ "id", "version", "previous_version", "doc_date", "currency", "description", "reference", "pnl_minor", "previous_pnl_minor", "legs": [{ "account_id", "project_id", "amount_minor" }], "reason", "undo_kind": "journal_entry_update" }`. Undo `kind: "journal_entry_update"` takes the entry id and puts the version before back, as a new version with the reason `undo: <reason>`, while the entry still reads as this update left it (its legs, date, description and reference); otherwise `conflict`. Only the member who made the update can undo it; several updates undo newest first.

### set_journal_entry_leg_project

```json
{ "idempotency_key": "je-leg-1", "journal_entry_id": "<the entry's line id>", "expected_version": "2", "leg_ordinal": 3, "project_id": "<project id>", "reason": "Property credit on the house" }
```

One leg's project, without sending every leg (owner or editor; FLOW-176). `leg_ordinal` is the leg's `ordinal` in `get_line_legs`; `project_id` is a project from `list_projects`, or `null` for none. The tool reads the entry's legs, changes that one leg's project, and books the result through `update_journal_entry`, so every rule, refusal, the version check, the history and the undo are that tool's. A leg the entry does not have is `refused` / `leg not found`. `idempotency_key` is 1 to 124 characters. Output `data` and undo (`kind: "journal_entry_update"`) are `update_journal_entry`'s.

### get_journal_entry_history

```json
{ "journal_entry_id": "<the entry's line id>" }
```

A journal entry's versions (any member; FLOW-174). Output `data`: `journal_entry_id`, `version` (the current one), `created_by`, `created_by_name`, `created_at` (who booked it), and `versions[]`, newest first. Each version has `version`, `current` (true for the current one), `doc_date`, `currency`, `description`, `reference`, `legs[]` (`account_id`, `project_id`, `amount_minor`, signed as `create_journal_entry` takes them), `pnl_minor`, and `written_by`, `written_by_name`, `written_at`, `reason` (who wrote it, when and why; `reason` is null for the version booked). A replaced version also has `replaced_by`, `replaced_by_name`, `replaced_at` and `replaced_reason` (the update, or its undo, that replaced it). A bank or manual line is `refused` / `not a journal entry`; another company's line or an unknown id is `not_found`.

### set_category_account

```json
{ "idempotency_key": "bind-deposits", "category_id": "<a kept-out category>", "account_id": "<Security deposit held>" }
```

The balance-sheet account a kept-out category's legs land on, its `posts_to` in `list_accounts` (owner or editor; FLOW-151, [0231](../decisions/0231-journal-income-category-account.md)). A category is bound by its name when it is created ([0210](../decisions/0210-balance-sheet-accounts.md); the built-in English names); any other kept-out category lands on Suspense, so bind it here: tenants' deposits to Security deposit held, owner contributions and withdrawals to Owner capital, a purchase price, closing costs or renovation to Property, loan proceeds to Loan principal. `account_id` is an asset or liability system account (not the bank, Suspense or VAT control), or `null` for the default (its loan part's account, else Suspense).

The category's lines are posted again: their legs move to the account, and no P&L figure moves (the P&L reads the category, not the account). A journal entry already booked keeps its legs. Refused: a category counted in the P&L (`the category is counted in the P&L`), a loan part category (`a loan part category posts by its part`), any other account (`a category posts only to a balance-sheet account`); another company's account or an unknown one `The write was refused.`; another company's category `category not found`. Refused while it would move a figure in a closed period (`refused` / `the books are closed through YYYY-MM-DD: this setting changes them`, FLOW-1170); move the closed date back with `set_books_closed_through` first. It counts the category's lines, a split or loan part filed to it included.

Output `data`: `{ "category_id", "account_id", "posts_to", "posts_to_name", "previous_account_id", "undo_kind": "category_account" }`. Undo `kind: "category_account"` takes the category id and puts the binding back while it is still the one written; otherwise `conflict`.

### create_account

```json
{ "idempotency_key": "acct-1", "name": "Deposits paid", "type": "asset", "description": "Deposits we paid out" }
```

Add a balance-sheet account to the chart (owner or editor; FLOW-152). `type` is `asset`, `liability` or `equity`; `name` 1 to 60 characters; `description` optional, up to 200. A system name (Suspense, Property, Owner capital, ...) is refused (`that name belongs to a system account`), as is a name already used (`account already exists`, case ignored). Output `data`: `{ "id", "name", "type", "description", "is_system": false, "archived": false, "archived_at", "undo_kind": "account_create" }`. Undo `kind: "account_create"` takes the account id and deletes it while it has no legs, journal legs or bound categories and still reads as written.

### update_account

```json
{ "idempotency_key": "acct-2", "account_id": "<account id>", "name": "Deposits paid out", "description": "", "type": "asset" }
```

Rename, describe (an empty `description` clears it) or retype a company account; give at least one field. The `type` changes only while the account has no legs (`account has postings, so its type can't change`). Refused: a system account (`system account can't be changed`), a category's account (`category account can't be changed`), an archived account (`account is archived`), a reserved or used name, and a call that changes nothing (`nothing to change`). Output `data`: the account plus `undo_kind: "account_update"`; undo takes the account id and puts the old values back while it reads as written (else `conflict`).

### archive_account

```json
{ "idempotency_key": "acct-3", "account_id": "<account id>" }
```

Archive a company account no longer used: it leaves `list_accounts` (unless `include_archived`) and is not bookable by `book_line`, `create_journal_entry` or `set_category_account` (`account is archived`). Refused: a system account; a balance in any project and currency on the books (`account has a balance of 388.00`); a category bound to it, a hidden `· ledger` category included (`account has linked categories`). Output `data`: the account plus `undo_kind: "account_archive"`; undo takes the account id and opens it again while it is still archived by that write.

### restore_account

```json
{ "idempotency_key": "acct-4", "account_id": "<account id>" }
```

Open an archived company account again (`account is not archived` when it is open). Output `data`: the account plus `undo_kind: "account_restore"`; undo archives it again while it has no balance or bound category.

### merge_account

```json
{ "idempotency_key": "acct-5", "from_account_id": "<account to merge away>", "into_account_id": "<account to keep>" }
```

Merge one company account into another of the same type (owner or editor): the categories bound to `from` (hidden `· ledger` ones too) and its journal entry legs move to `into`, their lines are posted again, and `from` is archived. Only balance-sheet legs move, so no P&L figure moves. `into` may be a system account (not the bank, Suspense or VAT control); `from` may not. Refused: the same account (`pick a different account`), different types (`accounts must be the same type`), an archived account, a category's account or Suspense as the target (`the account must be a balance-sheet account`). Output `data`: `{ "from", "into", "categories_moved", "journal_legs_moved", "undo_kind": "account_merge" }`. Undo `kind: "account_merge"` takes the FROM account id and moves everything back while it reads as written (else `conflict`). Refused while a category it rebinds has a line in a closed period (`the books are closed through DATE: this setting changes them`); move the closed date back with `set_books_closed_through` first.

### get_balance_sheet

```json
{ "as_of": "2026-03-31", "project_id": "<optional project id>" }
```

The balance sheet from the legs (any member, `mcp_balance_sheet`; FLOW-152). Per currency: `assets`, `liabilities` and `equity` (each `{ total_minor, accounts: [{ account_id, name, is_system, balance_minor }] }`, zero balances left out), `retained_earnings_minor` (the running P&L: minus the income and expense legs), `total_assets_minor`, `total_liabilities_and_equity_minor`, `difference_minor`, `balanced` (assets = liabilities + equity + retained earnings) and `warnings` (`suspense` or `uncategorized`: that account is not zero). Debit is positive; liabilities and equity show credit as positive. **Rule:** a line's legs count from the line's `doc_date` (the bank leg too), on posted lines that are not removed; draft legs are not on the books. `as_of` defaults to today. `project_id` keeps the legs filed to that project (an entry that spans projects may then not balance on its own).

### get_account_lines

```json
{ "account_id": "<balance-sheet account id>", "as_of": "2026-10-15", "from": "2026-01-01", "project_id": "<optional>", "currency": "ILS", "limit": 50, "offset": 0 }
{ "account_id": "<balance-sheet account id>", "from_start": true }
```

One balance-sheet account's movements (any member, `get_account_lines`; FLOW-165), the reports screen's account page. Output `data`: `account_id`, `name`, `type` (`asset`, `liability` or `equity`), `is_system`, `as_of` (default today), `from` (the period's first day; null from the start), `from_start`, `year_start` (1 January of `as_of`'s year whatever the period; kept for one release for older clients, read `from`), `project_id`, `project_name`, `currency`, `loan_ids` (the loans whose parts post to the account, as on a loan's principal), `currencies[]` (`currency`, `opening_minor` the balance before `from`, 0 from the start, `movement_minor` the period's change, `balance_minor` as of `as_of`, the same figure as the account's line in `get_balance_sheet`, and `count` the period's movements), `rows[]` and `has_more`. **The period (FLOW-171):** `from` (YYYY-MM-DD, on or before `as_of`) starts it on that day; `from_start: true` makes it the account's whole history, from its first leg, with no opening balance (not with `from`); with neither it starts on 1 January of `as_of`'s year, as before. `rows[]` are the period's movements up to `as_of`, newest first, one per line with its legs on the account summed: `transaction_id`, `doc_date`, `currency`, `amount_minor`, `description`, `party_name`, `project_id`, `project_name`, `part` (a loan part), `loan_id`, `line_amount_minor` (the whole line's signed amount). Signed as `get_balance_sheet` shows them: an asset's debit is positive, a liability's and equity's credit is, so a loan's principal payment reads negative. **Rule:** `get_balance_sheet`'s: a line's legs count from its `doc_date`, on posted lines that are not removed; draft legs are not on the books. `project_id` keeps the legs filed to that project and `currency` that currency's. `limit` is 1 to 100 (default 50). Another company's account or project, an unknown one, or an income or expense account is `not_found`; a bad argument is `validation`, before any read, and so is a `from` after `as_of` (after today when `as_of` is left out).

### get_pnl_statement

```json
{ "from": "2026-01-01", "to": "2026-10-31", "project_id": "<optional project id>", "by_project": false, "basis": "cash" }
```

The P&L as a statement (any member, `get_pnl_statement`; FLOW-160): the one the reports screen and its PDF show, so the three read the same numbers. `from` and `to` are both given or both left out (all time); `from` after `to` is `validation`. `basis` is `cash` or `invoiced` (default the company's). `project_id` reads one project, with a shared cost as its allocation; `by_project: true` adds a statement per project key; both together is `validation`. Output `data`: `from`, `to`, `basis`, `project_id`, `project_name`, `by_project`, `currencies[]`, `projects[]` and `review_count` (open review items on posted lines in the range, and on the project when one is named).

Each `currencies[]` row is one currency's statement, never converted: `currency`, `income_minor`, `expense_minor`, `net_minor` (income minus cost; both are positive), `income[]` and `expense[]` (categories, largest first: `id`, `name`, `amount_minor`, `count`, `own_minor` and `children[]`; a parent category holds its sub-categories, each `{ id, name, amount_minor, count }`, and `own_minor` is its own lines; a category with no sub-categories has none; `id` and `name` are null for lines with no category) and `kept_out[]` (the categories kept out of the P&L: `id`, `name`, `direction`, `amount_minor`, `count`, and `account_name` / `account_type`, the balance-sheet account their legs post to). With `by_project`, `currencies` is still the company's and `projects[]` holds `{ key, project_id, name, currencies[] }` per key: each project, then `overhead` (overhead costs) and `unassigned` (lines with no project), whose `project_id` and `name` are null.

**Rule:** the rows are `get_breakdown`'s, so the totals are its totals for the same range and basis: the company's by category, a project's and each `projects[]` key's by project. The projects add up to the company within 1 minor unit per shared part. Another company's project, or an unknown one, is `not_found`.

### export_report

```json
{ "kind": "both", "format": "xlsx", "columns": "project", "from": "2026-01-01", "to": "2026-10-31", "project_ids": [], "expand": true }
```

The reports as a file to download or share (any member, FLOW-162). It is the same file the reports screen's share button sends.

- **Arguments:**
  - `kind`: `pnl` (the default), `balance` or `both`.
  - `format`: `pdf` (the default), `xlsx` (FLOW-992), `csv` (kept for one release) or `json` (the table in the answer, no file).
  - `columns` (FLOW-991): `total` (the default), `project`, `month`, `quarter` or `year`. Columns are projects or periods, never both; the other is a filter.
  - `project_ids`: up to 50 project ids; empty or left out is every project. Several projects are added up. `project_id` is the older `project_ids: [id]`, and `by_project: true` the older `columns: "project"`; `project_id` with `project_ids`, or `by_project` with another `columns`, is `validation`.
  - The P&L takes `get_pnl_statement`'s `from`, `to` and `basis`, under the same rules. Period columns need both `from` and `to`, and at most 36 periods. `expand` (default `true`) lists each category's sub-categories under it.
  - The balance sheet takes `as_of` (default today in Israel; with `kind: "both"`, the P&L's `to`). With period columns it is read at each period's end instead.
- **Columns:**
  - `project`, P&L: a row per category and sub-category, a column per project. With no `project_ids`, a `כללי` column holds overhead and lines with no project (named `בלי פרויקט` when a project is itself called `כללי`), so the total equals the company P&L. With `project_ids`, only those projects and their total.
  - `project`, balance sheet: each project's column is the balance sheet read with that project. `כללי` is the company less the projects. A `נכסים נטו` row per column; equity is the company's and shows in the total column only, when no `project_ids` are given.
  - `month`, `quarter`, `year`: the P&L per period (the first and last clipped to the range), its total the sum of the columns; the balance sheet at each period's end, with no total column (the last column is `to`).
  - One read per column; more than 120 reads for one file is `validation`.
- **Output:** `data` is `{ "file_name", "mime_type", "size_bytes" }`. The file itself is the second item in the result's `content`: an embedded resource `{ "type": "resource", "resource": { "uri": "flow://reports/<file name>", "mimeType", "blob" } }`, base64. With `format: "json"`, `data` is `{ company, created_at, reports[] }`, each report `{ report, columns, period, projects, basis, grids[] }`, a grid per currency: `currency`, `columns[]`, `has_total`, `rows[]` (`kind`: parent, child, row, sub, mid or net; `label`; `amounts_minor[]`, null where a column has no figure; `total_minor`) and `notes[]`.
- **PDF:**
  - A4, Hebrew right to left, Rubik embedded. Portrait; landscape when a table has more than 4 amount columns.
  - The company, the report's dates, projects and basis, and page n of N on every page. Table heads repeat on each page.
  - Each report starts on its own page. A table shows up to 13 amount columns side by side; more go in another block below, the total in the last.
- **xlsx:** a sheet per report and a `פרטים` sheet (company, made at, period, projects, basis, notes). Right to left, the head row and the names column frozen. Amounts are numbers with cents in the currency's format; every total is a `SUM` or `+`/`-` formula; sub-categories sit in an outline group under their category.
- **CSV:** UTF-8 with a byte-order mark (so Excel reads the Hebrew), one row per line of the report, and amounts as decimals with a minus on money out. A cell that would start a formula is defused with `'`.

**Rule:** the numbers are `get_pnl_statement`'s and `get_balance_sheet`'s for the same arguments. Another company's project is `not_found`; a bad argument is `validation`, before any read.

The app's share button asks for the same file through flow-mcp's `report` route, with the user's own session. That route allows 10 files a minute per user (FLOW-166). One more is `429` with `rate_limited`, `retry_after_seconds` and a `retry-after` header. The MCP tool counts against the same limit of 10 files a minute per user, as well as in the token's read bucket, as every read does; over it, the tool returns `rate_limited`, with the seconds to wait in its message (`try again in N s`).

**Accounting reports as files (FLOW-1388).** `kind` also takes `trial_balance` (`as_of`, `year_start`), `general_ledger` (`from` and `to`; optional `account_id` for one account's lines), `journal` (`from` and `to`), `cash_flow` (`from` and `to`) and `depreciation_schedule` (`year`), each with an optional `project_id`, in the same formats. The numbers are those of `get_trial_balance`, `get_general_ledger`, `get_journal`, `get_cash_flow_statement` and `get_depreciation_schedule`. `columns`, `project_ids`, `by_project`, `basis` and `expand` are only for the P&L and the balance sheet. At most 5000 ledger lines (or journal entries) go in one file; `from` and `to` only go with the three period reports, and `year_start` may not be after `as_of` (`validation`: pick a shorter period). In `json`, `reports[]` carries `report` (the kind) and `title`.

```json
{ "kind": "trial_balance", "format": "xlsx", "as_of": "2026-06-30" }
{ "kind": "general_ledger", "format": "pdf", "from": "2026-01-01", "to": "2026-06-30", "account_id": "<optional account id>" }
```

### create_manual_entry

```json
{ "idempotency_key": "cash-1", "direction": "expense", "amount_minor": 35000, "doc_date": "2026-10-11", "payee": "Ajax Hardware", "project_id": "<project id>", "category_id": "<category id>", "method": "cash" }
```

A cash or cheque line with no bank document (owner or editor). `direction` is `income` or `expense`. `amount_minor` is whole minor units of the company currency, above zero (an expense is stored negative). `payee` (2 to 120 characters, no hidden character) is who the money went to or came from; it is the line's description. `category_id` is required and must be of the same direction. `project_id` is optional: `null` files the line as overhead (the sheet's בלי פרויקט). `method` is `cash` or `cheque`; a `cheque` needs `cheque_number` (1 to 20 letters, digits or hyphens), which is kept with the line. A cash line sends no number (`null`). Another company's project or category is `refused` with `project not found` or `category not found`. Output `data`: `{ "id", "direction", "amount_minor", "doc_date", "undo_kind": "manual_entry" }`. The line is a manual line (`source` manual).

Undo `kind: "manual_entry"` takes the line id and deletes the line while it still has the project, category, amount and date the write gave it; a moved or changed line is `conflict`, and a line another row still refers to (a split or a loan) is `conflict` too. A second undo is `not_found`.

### attach_document

```json
{ "idempotency_key": "doc-1", "transaction_id": "<line id>", "document": { "name": "receipt.pdf", "mime": "application/pdf", "bytes": 20480, "sha256": "<64 hex characters>" } }
```

Attaches one document to a line that exists, bank lines included. No line is made, so the count of lines does not change. `document.mime` is `image/jpeg`, `image/png`, `image/webp`, `image/heic` or `application/pdf`; `bytes` is 1 to 26214400; `sha256` is 64 hex characters (stored in lower case). The file is not stored and not read (receipt reading waits for FLOW-306): only this metadata is kept, in the line's `attachments`. The same `sha256` twice is `refused` with `document already attached`; more than 10 documents on a line is `too many documents`; a line of another company is `refused` with `transaction not found`. Output `data`: `{ "id", "documents", "undo_kind": "document_attach" }`, `documents` being the count on the line.

Undo `kind: "document_attach"` takes the line id and puts the document list back, while the list is still the one the write made; otherwise `conflict`.

## Notes and files on a line · FLOW-957

What the transaction page's הערה וקבצים and the approval card's לפני שמאשרים show and do. A line holds one note (owner, 2026-10-26): Mercury's note when the line has one, else the note written in Flow; files are many. Files are uploaded in the app only (the assistant has no file bytes to send): MCP reads them and removes its own.

### get_transaction_thread

`get_transaction_thread(p_transaction_id)`. Input: `{ "transaction_id": "<line id>" }`.

Output `data`: `transaction_id`, `company_id`, `notes[]` (at most one) and `files[]`, oldest first. A note: `id`, `source` (`flow`: written in Flow; `mercury`: the line's note in Mercury, whole, brought in by a Mercury sync while the line has no note written in Flow), `body` (up to 5000 characters), `mine`, `created_at`, `updated_at`, `edited`, `edited_in_flow` (Mercury's note was edited in Flow: the edit stays in Flow, Mercury keeps its own text, and syncs no longer replace it). A file: `id`, `note_id` (the note it came with, or null), `source` (`flow`, or `mercury`: an attachment copied from Mercury, whose own links expire), `file_name`, `mime` (a picture or `application/pdf`), `bytes`, `path` (in Flow's private `transaction-files` storage), `mine`, `created_at`. Removed notes and files are left out. A line of another company is `not_found`.

### add_transaction_note

```json
{ "idempotency_key": "note-1", "transaction_id": "<line id>", "body": "Paid in two parts" }
```

Owner or editor, on a line with no note yet: a line that has one is `refused` with `line has a note` (use `edit_transaction_note`). `body` is 1 to 5000 characters, trimmed. Output `data`: `{ "id", "transaction_id", "undo_kind": "note_add" }`. Undo `kind: "note_add"` takes the note id and removes the note while it still has this text; otherwise `conflict`.

### edit_transaction_note

```json
{ "idempotency_key": "note-2", "note_id": "<note id>", "body": "Lumber for back deck, phase 2" }
```

Owner or editor: the line's note, whoever wrote it, or Mercury's. An edit of Mercury's note stays in Flow (owner, 2026-10-25): nothing is sent to Mercury, and from then on a sync no longer replaces or removes it (`edited_in_flow`). Output `data`: `{ "id", "source", "undo_kind": "note_edit" }`. Undo `kind: "note_edit"` takes the note id and puts the text back while it is still this write's.

### remove_transaction_note

```json
{ "idempotency_key": "note-3", "note_id": "<note id>" }
```

Owner or editor: the line's note written in Flow. Mercury's note is edited, not removed. Files attached with it stay on the line. Output `data`: `{ "id", "transaction_id", "undo_kind": "note_remove" }`. Undo `kind: "note_remove"` takes the note id and brings it back.

### remove_transaction_file

```json
{ "idempotency_key": "file-1", "file_id": "<file id>" }
```

A file this user uploaded. Mercury's attachments stay. The stored file is kept so undo can bring it back. Output `data`: `{ "id", "transaction_id", "undo_kind": "file_remove" }`. Undo `kind: "file_remove"` takes the file id.

## Writes · cycle 4

A project, category or loan name (`create_project`, `update_project`, `delete_project`, `create_category`, `create_projects`, `create_categories`, `add_loan`, `update_loan`) with a control character, a line or paragraph separator, an invisible format character (zero-width, bidi marks and controls, BOM, soft hyphen, tag characters) or a blank filler is `validation` with message `name has an invisible or control character`, so a client knows to strip it (a pasted RLM, for example); ZWJ is allowed for emoji (FLOW-205). A no-break or other wide space inside the name is stored as a plain space. The database holds the app to the same rule: a new or renamed project, category or loan with such a character is refused (`23514`), and a name stored before the rule does not block other edits. A SUMIT budget section name, which came from outside, had such characters dropped instead (the SUMIT sync did not fail on it).

`create_project` and `create_category` record undo rows. Undo deletes the row only when nothing in the company references it, including a review row, an open reassign undo or an open `split_line` undo that would restore it (FLOW-205). Otherwise undo is `conflict` and the row stays.

### create_project

```json
{ "idempotency_key": "proj-1", "name": "Site Alpha", "status": "active", "type": "flip", "budget_minor": 500000 }
```

`status` is optional (`active` or `finished`). `type` is optional free text, up to 40 characters with the name's character rule (FLOW-445; decision [0176](../decisions/0176-project-opens-on-cash.md)). `budget_minor` is optional whole minor units of the company currency, or `null` for no budget; the project page warns when its expenses pass it. Output `data`: `{ "id", "undo_kind": "project" }`.

### set_forecast_item

```json
{ "idempotency_key": "fc-1", "month": "2026-10", "item_key": "invoice:<id>", "amount_minor": 480000 }
```

Changes one item of the month-end forecast (FLOW-141; owner or editor). It changes the forecast only, never the invoice, the bill or the recurring charge. `month` is `YYYY-MM`, this month or later (a past month is `refused` with `month ended`). `item_key` is the key `get_forecast` lists. Send only the fields to change: `amount_minor` (whole minor units, unsigned; `null` goes back to the usual amount), `due_on` (`yyyy-mm-dd`; `null` clears it), `moved_out` (`true` moves it to next month, `false` brings it back), or `reset` (`true`, alone: the item goes back to Flow's number). Returns `month`, `item_key`, `amount_minor`, `due_on`, `moved_out`, `id` and `undo_kind` (`forecast_item`: undo puts the item back to what it was, `conflict` once it changed again). Idempotency key and the write rate limit apply.

### reset_forecast

```json
{ "idempotency_key": "fc-r1", "month": "2026-10" }
```

Puts back every item of one month's forecast to Flow's numbers (איפוס, FLOW-141; owner or editor). `month` is `YYYY-MM`, this month or later. Returns `month`, `removed` (how many items had a change), `id` and `undo_kind` (`forecast_reset`: undo puts the month's changes back, `conflict` when one was set since).

### set_project_forecast_edit

```json
{ "idempotency_key": "pf-1", "project_id": "<project id>", "month": "2026-11", "row_key": "avg:<category id>", "amount_minor": 120000, "pace": "once" }
```

Changes a row of a project's next-month forecast, or adds a line ([0186](../decisions/0186-project-forecast-edits.md); owner or editor). It changes the forecast only, never a recurring charge, a line or a category. `month` is `YYYY-MM`, this month or later (a past month is `refused` with `month ended`) and at most 12 months after this one, the forecast's last (a later one is `validation`, FLOW-1066); the same bound holds for `remove_project_forecast_row`, `restore_project_forecast_row` and `reset_project_forecast`. Send `row_key` (a key from `get_project_forecast_edits`) to change that row, or `category_id` (and optionally `direction`, default the category's kind) to add a line, of a category that is not hidden, not kept out of the profit and not the loan principal (else `not_found`); one of the two. A row key must have the forecast's shape (`validation` otherwise). `amount_minor` is whole minor units, unsigned. `pace` is `once` (default: that month only), `month`, `2months`, `quarter` or `year` from that month. A second change of the same row and month replaces the first. `row_key` `add:<id>` in the month that line starts edits the line itself, its amount and its `pace`, so it can repeat ([0243](../decisions/0243-forecast-line-pace.md)); in a later month it is a change of that month. Returns `id`, `project_id`, `month`, `edit` and `undo_kind` (`project_forecast`: undo puts the forecast back, `conflict` once the edit changed again). Idempotency key and the write rate limit apply.

### remove_project_forecast_row

`idempotency_key`, `project_id`, `month`, `row_key`, optional `pace`. Takes one row out of the project's forecast (הסרה מהצפי; owner or editor; [0239](../decisions/0239-forecast-removal-sticks.md), [0268](../decisions/0268-forecast-removal-one-month.md)). `pace` `month` (default) takes it out from that month on, until it is restored; `once` takes it out of that month only, and the months after still expect it. A line added for that month (`add:<id>`) is deleted outright when it goes from that month on, or when it was for that month only; removed `once`, a line on a pace stays for the months after. One added for an earlier month is taken out of that month, or from it on. A row already out of the month stays out; one out of that month only and removed again with `month` is out from that month on. Returns `id`, `edit` (`null` when a line was deleted) and `undo_kind` (`project_forecast`).

### restore_project_forecast_row

`idempotency_key`, `project_id`, `month`, `row_key`. Brings a removed row back into the month's forecast (החזרה; owner or editor). Returns `id`, `removed` and `undo_kind` (`project_forecast`).

### reset_project_forecast

`idempotency_key`, `project_id`, optional `month`. Goes back to Flow's forecast (חזרה לצפי של Flow; owner or editor): with `month`, the edits made for that month go (their `start_month`, its removals included; a paced edit made for an earlier month stays); without it, every edit of the project. Returns `id`, `removed` and `undo_kind` (`project_forecast`: undo puts them back, `conflict` when one was set again since).

### update_project

```json
{ "idempotency_key": "proj-u1", "id": "<project id>", "name": "Site Road", "type": null, "budget_minor": null }
```

Changes only the fields sent (FLOW-445; owner or editor): `name` (2 to 120 characters, the name rule), `type` (up to 40 characters; `null` clears it), `budget_minor` (whole minor units; `null` clears the budget) and `status` (`active` or `finished`; `finished` sets the finish day, `active` clears it). At least one field; an unknown field is `validation`. A project of another company is `not_found`. Output `data`: `{ "id", "name", "type", "budget_minor", "status", "undo_kind": "project_update" }`. Undo puts the before values back while the project still holds the values this write set; otherwise `conflict`.

### delete_project

```json
{ "idempotency_key": "proj-d1", "id": "<project id>" }
```

Deletes a project that nothing refers to (FLOW-445; owner or editor): no line (filed, shared or split, removed ones too), no allocation, loan or supplier whose default project it is. A project in use is `refused` with the message `in use`, and the project stays. Output `data`: `{ "id", "name", "undo_kind": "project_delete" }`. Undo puts the project back with the same id and its fields.

### create_category

```json
{ "idempotency_key": "cat-new-1", "name": "Tools", "kind": "expense" }
```

There is no cost-type argument on categories. An optional `parent_id` creates it as a sub-category (FLOW-406); the rules of `set_category_parent` apply, and a broken rule is `refused`. Output `data`: `{ "id", "undo_kind": "category" }`, plus `parent_id` when one was given. A `create_categories` row takes the same `parent_id`; a row that breaks a rule fails alone.

### create_projects and create_categories

For a company setup: up to 100 rows in one write, so a setup of dozens of projects and categories stays inside the write rate limit ([0119](../decisions/0119-mcp-bulk-setup.md)).

```json
{ "idempotency_key": "setup-1", "items": [{ "name": "Site Alpha" }, { "name": "Site Beta", "status": "finished" }] }
```

```json
{ "idempotency_key": "setup-2", "items": [{ "name": "Tools", "kind": "expense" }, { "name": "Rent", "kind": "income" }] }
```

Rows take the same fields as `create_project` and `create_category`. The same name twice in one call (per kind for categories), an empty list, or more than 100 rows is `validation` for the whole call. Each row uses the key `idempotency_key:ordinal`, so the key is 1–124 characters. A bad row does not block good rows.

Output `data`: `{ "batch_key", "ok_count", "error_count", "results" }`. Each result is `{ "name", "ok": true, "id", "undo_kind" }` or `{ "name", "ok": false, "code" }`; category rows add `kind`. A name that is already taken is `refused` and adds `existing_id`, so a rerun of a setup still returns every id. [undo_batch](#undo_batch) with `batch_key` removes the rows that were created; a row that something already uses is `conflict` and stays.

### hide_category

```json
{ "idempotency_key": "hide-1", "category_id": "c0ffee00-1111-4000-8000-0000000000a1" }
```

Output `data`: `{ "id", "undo_kind": "category_hidden" }`. Undo restores the prior `hidden` flag. Hiding a category again while this user's earlier hide can still be undone (a second hide, or a re-hide after the app showed it) hides it and keeps that one undo, which restores the flag from before the first hide. Undo of a hide the app already reversed succeeds and changes nothing (FLOW-205).

### set_category_pnl

```json
{ "idempotency_key": "pnl-1", "category_id": "c0ffee00-1111-4000-8000-0000000000a1", "excluded": true }
```

Output `data`: `{ "id", "undo_kind": "category_pnl" }`. Undo restores the prior `excluded_from_pnl` value. `refused` / `loan category is fixed` for the three loan categories (any category with a `loan_part` in `list_categories`, seeded as `ריבית משכנתא`, `מסים וביטוח`, and `תשלומי הלוואה`), whatever their current name. Since [0128](../decisions/0128-loan-part-categories.md) it is also refused for any other category that holds a principal part or that a loan names for principal, when the flip would count it in the P&L. Interest, escrow and fees parts, and a loan's interest, escrow and fees categories, do not hold a category: those parts may sit on either side and follow the flip ([0130](../decisions/0130-loan-fees-installments.md), [0166](../decisions/0166-loan-interest-kept-out.md)). A new category whose English name matches a default kept-out name ([0099](../decisions/0099-categories-outside-pnl.md); case, spaces, punctuation, `&` or `and`, and a plural `s` are ignored, so `Owner distribution` and `CapEx/Rehab` match) starts kept out, and so does a category renamed into one. Other refusals match `category not found` and the usual write envelope. Refused while it would move a figure in a closed period (`refused` / `the books are closed through YYYY-MM-DD: this setting changes them`, FLOW-1170); move the closed date back with `set_books_closed_through` first. It counts the category's lines, a split or loan part filed to it included.

### set_project_investment

```json
{ "idempotency_key": "inv-1", "project_id": "8c1a0b2e-1111-4000-8000-000000000001", "currency": "USD", "purchase_minor": 25000000, "arv_minor": 40000000, "value_date": null }
```

Sets a project's investment figures: `currency` (an ISO code such as `USD` or `ILS`, default `ILS`; it cannot be cleared, and changing it does not convert the figures), then `purchase_minor`, `arv_minor` (after-repair value) and `value_minor` (worth today), in minor units of that currency, and `value_date` (YYYY-MM-DD), then `units` (how many units the property has, 1 to 9999), `land_minor` (the land's part of the purchase, in minor units) and `selling_cost_bp` (the costs of selling as basis points of the ARV, 0 to 3000; `null` is the default 8%; FLOW-1068). Every value is kept by its date in `project_values` for `get_property_returns` appreciation; a value for an earlier date drops the values after it, so an undo leaves no value behind. Name at least one; a key left out keeps its figure and `null` clears it. An amount must be a whole number of minor units, 0 or more; anything else, a currency that is not three capital letters, an impossible date, another key or none of the eight is `validation`. Output `data`: the currency and figures after, `project_id`, `undo_kind: "project_investment"` and `id`. Undo puts back the currency and figures before (units, land and the selling cost too), and is `conflict` when any of them changed since. Another company's project is `refused` / `project not found`. `get_project` returns the figures with rehab and equity in `investment` ([0143](../decisions/0143-project-investment.md)).

### set_category_rehab

```json
{ "idempotency_key": "rehab-1", "category_id": "c0ffee00-1111-4000-8000-0000000000a1", "rehab": true }
```

`rehab` is required: `true` counts the category as rehab on projects, `false` leaves it out, `null` follows the default. By default every category counts except those kept out of the P&L (`excluded_from_pnl`) and the loan parts (`loan_part` set), so the purchase and the loan payments stay out. A loan payment's fees part stays out too, even in a category that counts, unless that category is switched on (`true`). Switching on the principal category counts principal repayments as rehab, while the loan they repay is already in `current_equity_minor`. Output `data`: `category_id`, `rehab`, `in_rehab` (what the category comes to), `undo_kind: "category_rehab"` and `id`. Undo puts back the setting before, and is `conflict` when it changed since. Another company's category is `refused` / `category not found` ([0143](../decisions/0143-project-investment.md)). While the books are closed, a change (or its undo) that turns the rehab of a closed, paid expense line on a project or shared to one is `refused` / `the books are closed through YYYY-MM-DD: this setting changes them` (FLOW-863); move the closed date back with `set_books_closed_through` first.

### remember_supplier_category

```json
{ "idempotency_key": "rule-1", "transaction_id": "22222222-2222-4000-8000-000000000020", "category_id": "c0ffee00-1111-4000-8000-0000000000a1" }
```

Files the supplier's next lines in this line's category, as the transaction page's "כן, מעכשיו" does after a category change. That is the supplier's remembered category: a sync gives it to each new expense line from that supplier. Earlier lines do not change. `transaction_id` is an expense line with a supplier and a category of its own: not a split line, a shared line or a loan category. `category_id` is the category the line holds now (`get_expense.category_id`): the call is `conflict` when the line holds another one by then, so a rule never files the supplier under a category the owner already changed back. Output `data`: `supplier_id`, `supplier_name`, `category_id`, `category_name`, `prior_category_id` (what the supplier had, or null), `undo_kind: "supplier_category"` and `id` (the transaction id). Refused: `the line has no supplier` (also an income line), `the line has no category`, `a split line is not remembered`, `a loan category is not remembered`, `transaction not found` (another company's line too). Undo, with the transaction id, puts back the prior category; it is `conflict` once the supplier remembers something else, and a prior category that was deleted since comes back as none ([0216](../decisions/0216-lines-toasts-and-supplier-rule.md)).

### delete_category

```json
{ "idempotency_key": "catdel-1", "category_id": "c0ffee00-1111-4000-8000-0000000000a1" }
```

Deletes a category, even one with lines. Its lines keep their project, lose the category and go back to לאישור as lines with no category (an open review row with reason `missing_category`, unless one is open already); nothing guesses a new category for them. A line split by category with a part in it loses its whole split. Suppliers forget it as their remembered category. Output `data`: `category_id`, `name`, `lines` (how many lines on the books, not removed and not void, went back to review), `undo_kind: "category_delete"` and `id`. Refused: a loan category (`refused` / `loan category is fixed`), a category a loan or a loan payment part uses (`a loan uses this category`; move those first with `move_category_lines` or `update_loan`), another company's (`category not found`). Undo puts back the category with the same id, its lines, splits and remembered suppliers, and closes the review rows the delete opened; it is `conflict` once one of those lines has a category or a split again or the name is taken again, and `not_found` when the owner already undid it in the app ([0144](../decisions/0144-category-delete-and-move.md)).

### move_category_lines

```json
{ "idempotency_key": "catmove-1", "from_category_id": "c0ffee00-1111-4000-8000-0000000000a1", "into_category_id": "c0ffee00-1111-4000-8000-0000000000a2" }
```

Moves every line of one category to another of the same kind, and with them split parts (a line with a part in each keeps both parts, now on one category, FLOW-1360), loan payment parts, loan part categories and remembered supplier categories. The move hides neither category (`merge_category` in the app is this move plus hiding the source); the source may already be hidden, only the target must be visible. A moved line counts as the owner's choice. Output `data`: `from`, `into`, `lines` (lines on the books moved, a split line once), `undo_kind: "category_move"` and `id` (the source). Refused: the same category (`pick a different category`), a hidden or another company's target (`category not found`), another kind (`categories must be the same kind`), a loan part the target cannot take (`a loan uses this category for a part the other category cannot take`). Undo, with the source category id, moves exactly those back with their old flags; it is `conflict` once any of them was moved or re-tagged since. A remembered category the owner changed since stays ([0144](../decisions/0144-category-delete-and-move.md)).

### set_company_currency

```json
{ "idempotency_key": "currency-1", "currency": "USD" }
```

Sets the company's base currency (owner only), three capital letters. Nothing is converted. The base currency's row comes first in every `by_currency` list, it is the default for a new loan, a new project's investment currency and `get_breakdown`'s lines, and the base-currency twins of the ILS-only figures are in it: `by_currency[].prev_income_minor`, `prev_expense_minor`, `prev_net_profit_minor` (null without a period), `get_home` `net_profit_minor`, `get_project` `overhead_share_minor` and `get_profit_months` `months[].overhead_share_minor`. Each of those responses carries `base_currency`. Output `data`: `id` (the company), `base_currency`, `prior` and `undo_kind: "company_currency"`. A bad code is `validation`. Undo, with the company id, puts the prior currency back; it is `conflict` once the currency was changed again ([0147](../decisions/0147-company-currency.md)).

### rename_category

```json
{ "idempotency_key": "rename-1", "category_id": "c0ffee00-1111-4000-8000-0000000000a1", "name": "חשמל ומים" }
```

Renames a category (owner only). `name` is trimmed, 2 to 120 letters, and not another category's of the same kind; an income and an expense category may share a name. The id stays, so its lines, split parts, loans, remembered suppliers and flags stay. Loan categories can be renamed; match them by `loan_part`. Output `data`: `category_id`, `name`, `prior` (the old name), `undo_kind: "category_name"` and `id`. Refused: `category already exists`, `category name is too short`, `category name is too long`, `category not found`. Undo, with the category id, puts the old name back; it is `conflict` once the category was renamed again or while another category of the kind has the old name. A renamed `העברות` or `הכנסה אחרת` no longer gets the Mercury import's hint, which matches by name ([0148](../decisions/0148-category-rename.md)).

### set_category_parent

```json
{ "idempotency_key": "parent-1", "category_id": "c0ffee00-1111-4000-8000-0000000000a1", "parent_id": "c0ffee00-1111-4000-8000-0000000000a2" }
```

Puts a category under a parent category of the same company (owner only), or takes it out with `parent_id: null` (FLOW-406, [0164](../decisions/0164-sub-categories-and-groups.md)). There is one level only. Refused: `category_parent_nested` (the parent is itself a sub-category, or the category already has sub-categories), `category_parent_kind` (an income category under an expense one, or the reverse) and `category_parent_loan_part` (a loan category is never a parent or a sub-category). `category not found` and `parent not found` are `not_found`. The category's `group_name` follows the parent's name. A parent with sub-categories can't be deleted or merged away (`category_has_children`). Output `data`: `category_id`, `parent_id`, `prior` (the parent before, or null), `undo_kind: "category_parent"` and `id`. Undo, with the category id, puts the parent before back; it is `conflict` once the parent was changed again or the old parent can no longer take it.

### create_project_group

```json
{ "idempotency_key": "group-1", "name": "North sites" }
```

Creates a project group (owner only, FLOW-406). The name follows `create_project`: 2 to 120 letters, trimmed, no hidden character, and not a name another group of the company has (`project group already exists`, `refused`). Output `data`: `id`, `name`, `undo_kind: "project_group"`. Undo, with the group id, deletes the group; it is `conflict` while a project is in it or an open `set_project_group` write would put one back.

### set_project_group

```json
{ "idempotency_key": "group-2", "project_id": "c0ffee00-1111-4000-8000-0000000000b1", "group_id": "c0ffee00-1111-4000-8000-0000000000b2" }
```

Puts a project in a group (owner only), or takes it out with `group_id: null`. Moving it to another group takes it out of the first. Nothing in the P&L changes. `project not found` and `group not found` are `not_found`. Output `data`: `project_id`, `group_id`, `prior` (the group before, or null), `undo_kind: "project_group_member"` and `id` (the project id). Undo puts the group before back; it is `conflict` once the project's group changed again or the old group was deleted.

### set_project_not_relevant

```json
{ "idempotency_key": "not-relevant-1", "project_id": "c0ffee00-1111-4000-8000-0000000000b1", "kind": "arv", "marked": true }
```

Marks one of a project's attention items "not relevant" (לא רלוונטי), or clears the mark with `marked: false` (owner or editor; FLOW-1422, [0280](../decisions/0280-not-relevant-on-the-server.md)). `kind` is `arv` (a renovation's ARV the user will not set: the investment page drops its missing-ARV and ARV-is-an-estimate items) or `budget` (a project that needs no budget: the project page drops its no-budget card). No figure changes. Every member and device sees the mark, and `get_project` lists the marked kinds in `not_relevant`. Another kind is `validation`; an unknown project or another company's is `not_found`; a viewer is `forbidden`. Output `data`: `project_id`, `kind`, `marked`, `prior` (whether that kind was marked before), `not_relevant` (the marked kinds after, sorted), `undo_kind: "project_not_relevant"` and `id` (the write's id). Undo, with that id, puts the mark before back; it is `conflict` once that kind was changed again.

### set_category_group

Older form of `set_category_parent`, kept for older clients: a group name now names a parent category of that name and kind, made when there is none.


```json
{ "idempotency_key": "group-1", "category_id": "c0ffee00-1111-4000-8000-0000000000a1", "group_name": "חשבונות" }
```

Puts a category in a group (owner only), so a screen can fold the group's categories into one row; `null` or a blank name takes it out. The name is trimmed, up to 40 letters, with no invisible or control characters (that is `validation`, `name has an invisible or control character`). Totals, the P&L and reports stay per category. Output `data`: `category_id`, `group_name`, `prior` (the group before, or null), `undo_kind: "category_group"` and `id`. Refused: `category not found`. Undo, with the category id, puts the group before back; it is `conflict` once the group was changed again ([0149](../decisions/0149-project-category-months.md)).

### set_overhead_project

```json
{ "idempotency_key": "oh-1", "project_id": "8c1a0b2e-1111-4000-8000-000000000002" }
```

Marks one project as the company's overhead project. Expense lines filed to it with a project role count as overhead in `get_totals`, `list_projects`, and `get_project`, not as direct cost, and the overhead share of the after-overhead view includes them. `project_id: null` clears it. `project_id` is required. Output `data`: `{ "id", "overhead_project_id", "undo_kind": "overhead_project" }`, where `id` is the company id. Undo restores the prior overhead project, or is `conflict` if it changed since or the prior project was deleted. In `get_project`, the overhead project's `overhead_share_agorot` is 0 and its income is left out of the other projects' weights ([0117](../decisions/0117-overhead-project-weights.md)). A project in another company is `refused` / `project not found`. `list_projects` and `get_project` return `is_overhead`, and `get_totals` returns `overhead_project_id`. Refused while it would move a figure in a closed period (`refused` / `the books are closed through YYYY-MM-DD: this setting changes them`, FLOW-1170); move the closed date back with `set_books_closed_through` first. It counts the lines of the old and the new overhead project: filed to it, a split part on it, or a shared cost's allocation to it.

### rename_company

Renames the token's company. The owner only: a viewer or a read token is `forbidden`. There is no company argument, so another company cannot be named. The name is trimmed of all whitespace (the characters JavaScript `trim()` removes, such as tabs, line breaks and no-break spaces) and must be 2 to 100 characters, counted as code points so an emoji counts once, with no control or invisible character (the rule above; `validation` with that message) and wide spaces inside stored as plain ones; otherwise the call is `validation`. The app calls the same rule through `public.rename_company(p_company_id, p_name)`, which refuses any id but the caller's own company, and a direct update of `companies.name` is held to it too (`23514`), so the MCP, the RPC and the table accept and refuse the same names. Each rename and each undo writes one `audit_log` row (`update` on `companies`).

```json
{ "idempotency_key": "rename-1", "name": "Example Holdings" }
```

Output `data`: `{ "id", "name", "prior_name", "undo_kind": "company" }`. Undo with `kind: "company"` and the company id restores `prior_name`. If the current name is not the name this write set, undo is `conflict` and the current name stays.

### sync_bank

```json
{ "idempotency_key": "sync-1" }
```

There is no date range. Mercury sync is cursor-based (`sync_cursor`, `import_from`, lookback). Filtering after fetch would advance the cursor past dropped rows. `sync_bank` takes no dates and does not call `set_import_from`.

`sync_bank` answers at once with `data`: `{ "job_id", "state": "running" }` and the pull keeps running after the response ([0102](../decisions/0102-sync-bank-jobs.md)). The same `idempotency_key` returns the same job (its current state, without a second pull). To retry a failed job, send a new key. There is no undo: it brings Flow in line with the bank, as the scheduled sync does.

`not_found` / `bank is not connected` means there is no Mercury row in `connector_connections`; no job is started. A company may hold several Mercury connections ([0203](../decisions/0203-mercury-connections-and-synced-accounts.md)): one job syncs every connection whose accounts are chosen, and the counts add up. A connection whose accounts are not chosen yet syncs nothing; with none chosen the job fails with `not_found` / `bank is not connected`.

Errors from `sync_bank` itself: `validation` for a missing or malformed `idempotency_key`; `forbidden` for a read token or a revoked or expired one, as on every write tool; `conflict` for a key already used with another tool; `not_found` / `bank is not connected`; and `refused` / `The write was refused.` when the job could not be started. A pull that fails after the job starts is not an error here: it is the job's `error` in `get_sync_status`.

### list_bank_connections

`mcp_bank_connections`, no arguments ([FLOW-938](../backlog/tasks/FLOW-938.md), [0203](../decisions/0203-mercury-connections-and-synced-accounts.md)). Read tool; any member reads it. What Settings › חיבורים › Mercury shows: `data.connections[]`, by slot, one per organisation's key (slots 1 to 9):

- `id` (the connection; the `undo` id of the two writes below), `slot`, `provider` (`mercury`), `org_label` (the organisation's name in Mercury, null until a sync reads it).
- `connected`: false once the key stopped working (`last_error` `auth`); the owner reconnects in the app.
- `accounts_chosen`: false until the owner picks the accounts (the app's step 3); nothing of that connection syncs before.
- `import_from`: `start` (all Mercury keeps) or the day the connection imports from; null before the choice.
- `last_sync_at`, `last_error`, `syncing` (a run holds the connection, claimed in the last 10 minutes).
- `accounts[]`, in Mercury's order: `id`, `name` (the owner's nickname in Mercury, else Mercury's name), `last4`, `kind` (`checking`, `savings`, `credit`, `treasury` or `other`), `balance_minor` (cents, null when Mercury sent none), `synced`, `skipped` (left out by the owner), `new` (Mercury reported it after the choice, neither synced nor left out: the app's "ב־Mercury נפתח חשבון חדש… לסנכרן אותו ל־Flow?"), and `import_from` (`start` or the day a synced account imports from; null when it does not sync).
- `new_account_ids`: the accounts with `new` true.

Connecting a key, replacing it and disconnecting stay in the app: a key is a secret the assistant never handles.

### set_bank_accounts

```json
{ "idempotency_key": "bank-1", "slot": 1, "account_ids": ["<account id>", "<account id>"], "from": "2026-04-01" }
```

Chooses which accounts of one connection sync, as the app's step 3 (after the key) and its synced accounts list (חשבונות מסונכרנים) do. Write tool, owner only, `mcp_set_bank_accounts`, which saves through the app's `set_mercury_accounts`, so the rules are the app's:

- `account_ids`: the accounts that sync, 1 to 200, each listed on that connection. Every other listed account is left out (`skipped`) and is not asked about again.
- `from`: where an account added now starts: `start` (all Mercury keeps) or a day (`YYYY-MM-DD`, not after today in Israel). Left out or null: the first choice starts at the start, an account added later starts today. Accounts already synced keep their start.
- An account taken out keeps the lines already imported; its new lines stop coming in. An account added with a start before today makes the next sync read back to it; lines already in are updated, never doubled.

Output `data`: `id` (the connection), `slot`, `account_ids` and `skipped_account_ids` (sorted), `added` (accounts newly synced), `import_from` (the connection's earliest start, or `start`), `reread` (true when the next sync reads back; `sync_bank` brings the lines in now, else the daily sync does) and `undo_kind: "bank_accounts"`. Undo, with the connection id, puts the synced accounts, the skipped list and the starts from before back (a first choice undone leaves the connection unchosen again); it is `conflict` once they were changed again, and lines already imported stay. Errors: `forbidden` / `owner only` for an editor's or a viewer's key (`forbidden` / `forbidden` for a read token); `validation` / `account is not on this connection`, `import date is invalid`, `import date is after today`, or `validation` for a slot outside 1 to 9, no account, or a `from` that is neither `start` nor a real day; `not_found` / `bank connection not found` for a slot with no connection.

### answer_bank_account

```json
{ "idempotency_key": "bank-new-1", "slot": 1, "account_id": "<account id>", "sync": true }
```

Answers the app's question on a new account ("כן, לסנכרן" / "לא"). Write tool, owner only, `mcp_answer_bank_account`, through the same `set_mercury_accounts`. `account_id` is an account with `new` true in `list_bank_connections`. `sync` true syncs it from the connection's own start (as the app's yes does: a new account has little history); false leaves it out, and it is not asked again. An account that is not new is `refused` / `account is not waiting for an answer`; one the connection does not list is `validation` / `account is not on this connection`. Output and undo as `set_bank_accounts`.

### list_transfer_matches

`list_transfer_matches`, no arguments ([FLOW-941](../backlog/tasks/FLOW-941.md), [0205](../decisions/0205-transfer-match-suggestions.md)). Read tool; any member reads it. What Home's "העברות לבדיקה" screen lists, but every pair however old: the screen and Home's count show only pairs whose two lines are dated within the last 90 days, and the tool (`p_all`) lists the rest too, so an agent can work through the backlog. Between two Mercury organisations (two connections) Mercury may name a recipient instead of the other account, so one transfer comes in as two lines: money out on one connection and money in on the other. Flow suggests the pair; the user decides whether it is a transfer or a coincidence. `data.matches[]` (up to 100), each:

- `out` and `in`: `transaction_id`, `doc_date`, `amount_minor` (unsigned minor units), `currency`, `description`, `party` (the supplier or customer, or null), `slot` and `org_label` (the connection and its organisation), `account_name`, `account_last4`.
- `day_diff`: the days between the two lines; `name_hint`: one side's payee names the other organisation.

A pair is a posted Mercury money-out line (not a refund) and a posted Mercury money-in line on synced accounts of two different connections, the same amount and currency, dated within 3 days, both still counted in the profit (not already a transfer, a loan part or kept out), neither split, a loan payment or an invoice's linked deposit, neither in a confirmed pair, and the pair not rejected. Each line is in one suggestion at most: the closest dates first, then a name hint, then the newest. A company with fewer than two chosen connections gets none.

### confirm_transfer_match

```json
{ "idempotency_key": "xfer-1", "out_transaction_id": "<money-out line>", "in_transaction_id": "<money-in line>" }
```

"זו העברה בין החשבונות שלכם?" — yes. Write tool, owner or editor, `mcp_answer_transfer_match` (`p_same` true), which saves through the app's `answer_transfer_match`. Both lines become a transfer, filed as Flow files a transfer to an own account it does not skip: the category העברות of each line's kind (created as the default one, out of the profit and the cash view, when the company has none), out of the profit (`in_pnl` false) and out of the cash view (`in_cash` false). An open review of either line is set aside, and the sync does not queue either line again while the pair is confirmed (even after Mercury edits it). Any pair the list gives, however old. Output `data`: `out_transaction_id`, `in_transaction_id`, `same: true`, `undo_kind: "transfer_match"` and `id` (the money-out line). Undo gives both lines back their category from before and their switches where nothing changed them since, and reopens their reviews; it is `conflict` once the pair was answered again. Errors: `refused` / `not a transfer pair` (not posted Mercury lines, money out then money in, on synced accounts of two different connections, of the same amount and currency, within 3 days), `refused` / `already matched` (a line is in another confirmed pair), `refused` / `transaction not found`, `refused` / `line has a split by category` or `loan line is fixed`; `validation` for the same id twice or a malformed id; `forbidden` for a viewer's or a read token.

### dismiss_transfer_match

```json
{ "idempotency_key": "xfer-2", "out_transaction_id": "<money-out line>", "in_transaction_id": "<money-in line>" }
```

"לא, צירוף מקרים". Write tool, owner or editor, `mcp_answer_transfer_match` (`p_same` false). The pair is never suggested again and both lines stay as they are; each may still pair with another line. A confirmed pair is taken back first. Output as `confirm_transfer_match` with `same: false`; undo (kind `transfer_match`, the money-out line) suggests the pair again.

### list_utility_refunds

```json
{ "project_id": "<property, optional>", "as_of": "2026-06-30", "all": false }
```

([FLOW-1134](../backlog/tasks/FLOW-1134.md), [0265](../decisions/0265-utility-refunds.md)). Read tool; any member reads it. Utility bills the tenant has not paid back. A utility is one supplier's bills for one property and currency: an expense filed to a property in a category named חשבונות or under it; an expense paid with a card whose name names exactly one property and says `utilities` or `utility` (the card-name rule of decision 0262), wherever it is filed; or a supplier the owner added (`set_utility_payer` `added`). Each is tenant-paid unless the owner set it company-paid; a company-paid utility's bills are never checked.

For every bill of a tenant-paid utility (an expense line that is not a credit note, over one unit of its currency), from the first one in the books, Flow looks for a money-in line (an income line; a supplier's credit note is not one) dated from one month before the bill to `as_of` (default Israel's today), filed to the bill's property and to one of the bill's refund categories, not the refund of another bill, whose amount is **exactly** (FLOW-1143, the owner's rule of 2026-11-09):

1. the bill (`rule: "bill"`);
2. the sum of several of the property's open bills of that month in one category (`"bills"`; any 2 or 3 of the month's first 12 open bills of that category, or the whole month's).

A bill's refund categories ([FLOW-1446](../backlog/tasks/FLOW-1446.md)) are its own category, the income category named "החזר" and its name (מים וביוב: החזר מים וביוב), and, tried after those, the general החזרי הוצאות משוכרים. A line split by category counts by each part. A bill that is itself split counts its utility parts on its own property.

Such a match counts as refunded by itself (`state: "refunded"`, `source: "auto"`). Flow suggests nothing: an amount in another category, the rent plus bills, or a payment with no property is not counted, and the user may pick the refund with `answer_utility_refund` `matched`. Bills are matched oldest first, the lower rule first, then the closer date. A pair the user rejected is never matched again. A bill with no match 30 days or more after its date is `not_refunded` (younger: `waiting`); a closed one is `seen`.

Without `all` the list is the app's: bills not refunded, and refunds the user matched that sit in another category. `all: true` lists every bill with its state. Output `data`: `as_of` and `bills[]`: `bill_transaction_id`, `project_id`, `project_name`, `supplier_id`, `supplier_name`, `currency`, `category_id`, `category_name`, `amount_minor`, `doc_date`, `days`, `state`, `source` (`auto`, `owner` or null), `rule` (null for an owner's match), `group_bill_transaction_ids` (the bills one payment refunds), `no_rent` (the property had no rent line in the bill's month: "חודש בלי שכירות"), `payment` (null, or `transaction_id`, `doc_date`, `amount_minor`, `currency`, `description`, `party`, `project_id`, `category_id`, `category_name`, `split`, `project_name` (null with no project) and `parts[]`: when the line is split by category, each part's `category_id`, `category_name`, `project_id`, `project_name`, `amount_minor` and `memo` in part order, `[]` when it is not), `wrong_category` (the payment is filed to none of the bill's refund categories: "ייתכן שסווג לא נכון"; false once the user kept it), `keep_category` and `refiled`. Errors: `refused` for another company's property or a failed read; `validation` for a malformed id or date.

### count_utility_refunds

`{ "as_of": "2026-06-30" }` (optional). Read tool, for Home's row. Output `data`: `as_of`, `not_refunded_count`, `not_refunded_by_currency[]` (`currency`, `amount_minor`) and `suggested_count` (always 0 since FLOW-1143: Flow suggests nothing), as `list_utility_refunds` counts them.

### list_utility_payers

`{ "project_id": "<property>" }`. Read tool. A property's utilities: `data.project_id` and `utilities[]`: `supplier_id`, `supplier_name`, `currency`, `payer` (`tenant`, the default, or `company`), `added`, `found` (from its חשבונות lines), `usual_minor` (the median of its last 3 bills, worked out on read; null with none), `bill_count`, `last_bill_date`, and `category_id` and `category_name` (the latest bill's). Errors: `refused` for another company's property.

### list_utility_months

`{ "project_id": "<property>", "as_of": "2026-06-30" }` (`as_of` optional, default Israel's today). Read tool; any member reads it ([FLOW-1144](../backlog/tasks/FLOW-1144.md)). A property's utility bills by month: `data.project_id`, `as_of` and `months[]`, newest first, from the property's first tenant-paid utility bill or first rent line to the as-of month. At most 600 months are listed (the as-of month and the 599 before it). An as-of date more than a year after today is refused (`validation`, FLOW-474). Each month: `month` (YYYY-MM-01), `rent_in` (the sum of its rent lines: income under the rent category, as `list_utility_refunds` reads it), `bills_paid` (the sum of the tenant-paid utility bills dated in it), `not_refunded` (the part of those bills not refunded and not closed by the user, waiting ones included), `rent_lines[]` (`transaction_id`, `doc_date`, `amount_minor`, `currency`, `party`, `category_name`, and `parts[]` with `category_name` and `amount_minor` for a split line, FLOW-1146) and `bills[]` (`bill_transaction_id`, `doc_date`, `amount_minor`, `currency`, `supplier_name`, `category_name`, `state` as `list_utility_refunds` gives it). Company-paid utilities are left out. Errors: `refused` for another company's property; `validation` for a malformed id or date.

### list_utility_income

`{ "bill_transaction_id": "<bill>", "months": 2, "as_of": "2026-06-30" }` (`months` and `as_of` optional). Read tool; any member reads it ([FLOW-1159](../backlog/tasks/FLOW-1159.md)). The money that came in around one tenant-paid utility bill, to see whether the tenant paid it back. `months` (default 2) is how many months before and after the bill's date to read, clamped to 1..6. Output `data`: `as_of`, `months` (as clamped), `from` and `to` (the window), `bill` (`bill_transaction_id`, `doc_date`, `amount_minor`, `currency`, `category_id`, `category_name`, `supplier_name`, `project_id`, `project_name`, `state` as `list_utility_refunds` gives it, `days`, and `payment_transaction_id`: its refund, or null) and `lines[]`, newest first: every posted money-in line in the window that is on the bill's property, or has a split part on it (a part with no project of its own is on the line's). Each line: `transaction_id`, `doc_date`, `amount_minor`, `currency`, `party`, `description`, `project_id`, `category_id`, `category_name`, `refund_category` (true when a refund of this bill may be filed there), `parts[]` (the line's split parts on the property, in order: `category_id`, `category_name`, `refund_category`, `amount_minor`, `memo`; `[]` when it is not split) and `refunded_bills[]` (the utility bills the line is the refund of, oldest first: `bill_transaction_id`, `doc_date`, `amount_minor`, `category_id`, `category_name`). Errors: `refused` / `transaction not found` for another company's line or a line that is not a tenant-paid utility bill; `validation` for a malformed id, a non-integer `months` or a malformed date.

### set_utility_payer

```json
{ "idempotency_key": "payer-1", "project_id": "<property>", "supplier_id": "<supplier>", "currency": "ILS", "payer": "company", "added": false }
```

Write tool, owner or editor, `mcp_set_utility_payer`. `payer` `tenant` (השוכר מחזיר) or `company` (החברה משלמת: its bills are not checked, which closes the open ones); `added: true` adds a supplier by hand; `payer: null` removes the row. Output `data`: `project_id`, `supplier_id`, `currency`, `payer`, `added`, `prior` (null, or `payer` and `added` before), `undo_kind: "utility_payer"` and `id` (the write). Undo puts the prior back; `conflict` once it changed again. Errors: `refused` / `project not found` or `supplier not found` (another company's ids included), `validation`.

### answer_utility_refund

```json
{ "idempotency_key": "refund-1", "bill_transaction_id": "<bill>", "state": "matched", "payment_transaction_id": "<money-in line>" }
```

Write tool, owner or editor, `mcp_answer_utility_refund`. `state`: `matched` with a payment (זה ההחזר? כן; the books stay as they are), `rejected` with a payment (לא; never counted again for the bill), `seen` without one (ראיתי, אין צורך בטיפול), or `null` to take the bill's answer back (with a payment: that pair's answer). Taking back a refund Flow counted by itself (`source: "auto"`) records the pair as `rejected`, so it is not counted again. `as_of` is the day that auto refund is looked up for. `keep_category` (only with `matched`): `true` keeps a payment filed elsewhere as it is (להשאיר), so the list drops its wrong-category note; `false` takes the keep back. Output `data`: `bill_transaction_id`, `state`, `payment_transaction_id`, `prior_state`, `prior_payment_transaction_id`, `keep_category`, `undo_kind: "utility_refund"` and `id` (the write). Undo puts the bill's answers back as they were; `conflict` once they changed again. Errors: `refused` / `transaction not found` (another company's line), `not a utility bill`, `not a refund payment` (not money in, or another currency), `undo the refile first`; `validation`.

### mark_utility_refunds_seen

`{ "idempotency_key": "seen-1", "project_id": "<property>", "as_of": "2026-06-30" }`. Write tool, owner or editor, `mcp_mark_utility_refunds_seen` (סימון הכל כנראה). Closes every `not_refunded` bill of the property as seen; a bill still waiting stays open. Output `data`: `project_id`, `bill_transaction_ids`, `undo_kind: "utility_refunds_seen"` and `id` (the write). Undo opens every one of them again. Errors: `refused` / `project not found`.

### refile_utility_refund

`{ "idempotency_key": "refile-1", "bill_transaction_id": "<bill>", "payment_transaction_id": "<money-in line>" }`. Write tool, owner or editor, `mcp_refile_utility_refund`: the one-tap fix (העברה ל<category> כהחזר) for a refund the user matched that sits in another category. When the payment is the bills it refunds and they are of one category, it moves to the bill's category and property (`mode: "move"`, as `assign_expense` files it). Otherwise (rent plus the bills, or bills of two categories) it is split in one call: a part per bill category on the property, and the rest in its own category when more than one unit is left (`mode: "split"`, `part_minor` the bills' parts). Every bill matched to the payment is refiled, and undo works from either. Output `data`: `bill_transaction_id`, `payment_transaction_id`, `mode`, `category_id`, `part_minor`, `refile` (what it changed), `undo_kind: "utility_refile"` and `id` (the write). Undo puts the payment back as it was; `conflict` / `line changed since` once the line was changed after it. Errors: `refused` / `transaction not found`, `refund not matched`, `refund already in the bill's category`, `line has a split by category`, `line has an open review`.

### get_sync_status

```json
{ "job_id": "…" }
```

Read tool. Offered to read and write tokens, and it takes the read rate bucket, so polling does not use up writes. Readable by the user who started the job, in the same company; another user's job is `not_found`. A job that finished more than 7 days ago (or never finished, after a day) is dropped when that user starts a new sync and then reads `not_found` ([FLOW-207](../backlog/TASKS.md#flow-207)). A failed job's `error` is one of `unavailable` / `retry`, `unavailable` / `unavailable`, `not_found` / `bank is not connected`, `refused` / `bank key was rejected; reconnect in Settings`, or `refused` / `The bank sync failed.`; anything else is stored as the last. `unavailable` / `retry` also carries `reason` ([FLOW-1168](../backlog/tasks/FLOW-1168.md)); a job stored before that has none.

Output `data`: `{ "job_id", "state", "started_at", "finished_at" }` plus:

- `state: "running"`: nothing else yet.
- `state: "done"`: `added`, `duplicates`, `removed`, `newest_date`, and `complete`. `added` is new lines. `duplicates` counts lines already stored, skipped as new and refreshed in place. `removed` is voided or dropped lines. `newest_date` is the latest `doc_date` among live Mercury transactions, or null. `complete` is `false` when the pull did not read everything: it stopped at its page cap (20 pages of 100), or one of several bank connections failed. The lines it read are stored and the next `sync_bank` (or the scheduled sync) carries on from there, so send `sync_bank` again with a new key for the rest; `true` when it read everything. A job stored before FLOW-1168 has no `complete`.
- `state: "failed"`: `error` `{ code, message }`, and for `unavailable` / `retry` a `reason`: `busy` (a sync ran a moment ago, or another run holds the connector: send `sync_bank` again in a minute with a new key), `rate_limited` (Mercury asked Flow to wait; `retry_at`, when Mercury said until when, is the earliest time a retry can run), or `unknown` (the run never reported its end; it may have brought lines in, so read the lines before you retry). `not_found` / `bank is not connected`. `refused` / `bank key was rejected; reconnect in Settings`. `refused` / `The bank sync failed.`: any other failure, including a result whose shape the finish step rejected. A job still running after 5 minutes reads as `unavailable` / `retry` with reason `unknown`.

The finish step stores a result only when it is exactly `added`, `duplicates`, `removed` (whole numbers, not negative) and `newest_date` (`YYYY-MM-DD` or null); `complete` and `reason` come beside it and are stored only from a fixed set. The token that started a job still records its end after it is revoked or expires while the pull runs, and flow-mcp tries a finish that was not stored once more.

### get_jev_status

`mcp_jev_status`, no arguments ([0124](../decisions/0124-jev-after-sync.md)). Read tool. Output `data`: `enabled` (true only when the connector is on and `mode` is `shadow` or `auto`), `mode` (`off` when there is no setting), `threshold`, `daily_call_cap` (calls per UTC day), `calls_today` (used calls plus any open run's reservation), `last_run_at` (the end of the latest run, or its start while it runs; null before the first), `lines_without_suggestion` (open expense and income lines in לאישור with no Jev suggestion for the pinned model, including lines waiting to retry after a failure), `lines_not_retried` (of those, lines Jev refused as invalid, HTTP 400 or 422, in a run where it answered another line of the same company, at most 3 a run: not sent again until the line's description, date, direction, supplier or customer, amounts, currency, role, card or account change, the company's projects or categories change, the model version changes, or 30 days pass; [FLOW-1168](../backlog/tasks/FLOW-1168.md)), `prefilled_today` (lines auto mode filled this UTC day and not undone, including ones approved since) and `prefilled_open` (lines still open in לאישור that hold an auto fill not undone) ([0145](../decisions/0145-jev-auto-mode.md)). Counts only; no line text.

### get_jev_accuracy

`mcp_jev_accuracy`, optional `from` and `to` (`YYYY-MM-DD`, inclusive, by the UTC day the review was approved or changed; omit both for all time; `from` after `to` is `validation`) ([0126](../decisions/0126-jev-outcomes.md)). Read tool. Output `data`: `from`, `to`, `threshold`, `lines` (resolved lines that had a Jev suggestion), `all_matched` (every compared field matched), `project_compared`, `project_matched`, `category_compared`, `category_matched`, `at_threshold` (`lines`, `all_matched` for confidence at or above `threshold`, what auto mode would pre-fill), and `bands[]` (`band` high/medium/low, `min` 0.9/0.7/0, `lines`, `all_matched`). A shared, overhead or multi-project line is not compared on project; a line split by category is not compared on category. An undone approval drops out. Counts only.

### get_anomalies

`mcp_review_anomalies`, no arguments ([0131](../decisions/0131-jev-patterns.md)). Read tool. Output `data.anomalies[]` for the open review lines (newest 500), each with `transaction_id` and `kind`: `duplicate` (`other_transaction_id`, `other_doc_date`: another posted line of the same supplier or customer, document kind, gross amount and currency, within 7 days; not an invoice and its receipt, a cancelled invoice, or two loans' payments), `amount_spike` (`typical_amount_minor`, `ratio`: at least 3 times the median of that party's last 12 lines in the year before, and at least 100.00 more), `new_party_large` (`company_p90_minor`: a party's first line at or above the company's 90th percentile posted line over the year up to the newest open line). Income is compared on invoices only, so a receipt paying several invoices is not a spike. Each flag also has `jev_score` (0 to 1: how likely Jev thinks the flag is a real problem, asked in the same call that labelled the line; null when Jev did not score it) ([0134](../decisions/0134-jev-reasons-income-scores.md)). A flag is a reason to look; it changes nothing.

### get_jev_suggestions

`mcp_jev_suggestions`, no arguments ([0134](../decisions/0134-jev-reasons-income-scores.md), [0139](../decisions/0139-jev-corrections.md)). Read tool. Output `data.suggestions[]` for the open review lines (newest 500) that have a Jev suggestion: `transaction_id`, `direction` (`expense` or `income`), `project_id`, `project_name`, `category_id`, `category_name` (null when Jev did not answer that field), `no_project` (true when Jev answered no project: overhead, or not one project), `confidence`, `reason`, `party_filings`, `matching_filings`, `anomaly_score` (Jev's score of an anomaly flag on the line, or null), `prefilled` (auto mode filled this line and it was not undone, [0145](../decisions/0145-jev-auto-mode.md)). `reason` comes from SQL, from the supplier's or customer's last 5 filed lines of the same direction: `same_as_last` (the answered fields equal the last one), `usual_for_party` (they equal at least 2 of them), `new_party` (none filed yet), `model_only` (none of these), `forecast_line` (the line is one the user added to a project's forecast, and the suggestion agrees with that line's project and category; it comes before the others, [0187](../decisions/0187-forecast-line-match.md)). `forecast_month` is that forecast month (`YYYY-MM`), null on any other reason. A `no_project` suggestion matches a filed line with no project, filed as shared or overhead, or filed to the company's overhead project. Jev only suggests; filing a line is still `assign_expense` or `assign_expenses`.

### set_jev_mode

```json
{ "idempotency_key": "jev-mode-1", "enabled": true, "mode": "auto", "threshold": 0.9 }
```

Turns the Jev tagger on or off and sets its mode and threshold, as Settings → חיבורים → תיוג חכם does ([FLOW-702](../backlog/TASKS.md#flow-702), [0145](../decisions/0145-jev-auto-mode.md)). Write tool, `mcp_set_jev_mode`, which calls `set_company_integration` for the token's company; a viewer cannot write. `enabled` is required; `mode` is `off`, `shadow` (suggestions only) or `auto` (Jev fills what it is sure of at or above the threshold; every line still waits for approval, and `undo_jev_prefill` takes a fill back); `threshold` is 0.50 to 1 (the app offers 0.80, 0.85, 0.90 and 0.95). A mode or threshold left out keeps the stored one (`shadow` and 0.90 when the company has no setting; a company made since [0204](../decisions/0204-jev-on-for-new-companies.md) starts on, `auto`, 0.90). Mode `off` is off: `enabled` is stored and returned `false` with it, so `enabled` and a mode that is on always agree ([FLOW-1166](../backlog/tasks/FLOW-1166.md)). Output `data`: `id` (the company), `enabled`, `mode`, `threshold`, `prior` (the values before, or null when Jev was never set) and `undo_kind: "jev_mode"`. Undo, with the company id, puts the values before back (or removes the setting when there was none); it is `conflict` once they were changed again.

### undo_jev_prefill

```json
{ "idempotency_key": "jev-undo-1", "transaction_id": "<ledger id>" }
```

Takes back Jev's auto fill on one open review line ([FLOW-702](../backlog/TASKS.md#flow-702), [0145](../decisions/0145-jev-auto-mode.md)). Write tool, `mcp_undo_jev_prefill`. It puts back the project, the allocation (expense lines) and the category the line had before the fill, from the `jev_prefills` audit row. The line stays in לאישור; nothing is approved. `not_found` / `nothing to undo` when the line has no fill that is not undone; `conflict` / `line changed since` when the owner assigned the line or confirmed the filled field, or the project, its one allocation or the category no longer hold Jev's values; `already_closed` when the line is no longer open; `not_found` for an unknown line or another company's. Output `data`: `{ "transaction_id", "loan_id", "project_id", "category_id" }`, the values put back. Since [0254](../decisions/0254-jev-loan-split.md) a fill can also be a loan split: when Jev reads a servicer's payment as a loan payment (its weight on the loan categories together reaches one half, [0272](../decisions/0272-jev-loan-split-by-loan-weight.md)), auto mode splits the line onto the one loan whose payment (or last attached payment) equals it, with the schedule's interest, escrow and principal, instead of filing the whole line under that category; `loan_id` names that loan (null for a project or category fill), and the undo clears the split while its parts are still the ones Jev wrote (`conflict` / `line changed since` once the owner changed them).

### get_missing_bills

`missing_bills`, no arguments ([0131](../decisions/0131-jev-patterns.md)). Read tool. Output `data.missing[]`: recurring suppliers and customers whose due month has come with no line yet, after their usual day plus 5 days in the due month (Israel time; on the month's last day when that falls later). Monthly ones (a line in at least 3 of the last 6 complete months and one of the last 2) are due every month; a pace of every 2 months, quarter or year is due one pace after the last bill ([0175](../decisions/0175-recurring-pace-dismissals.md)). Alerts the token's user dismissed in the app are left out. A supplier the owner marked recurring ([set_line_recurring](#set_line_recurring)) counts too, and one marked not recurring never does ([0172](../decisions/0172-recurring-charges.md)). Each has `direction`, `party_id`, `party_name`, `supplier_id` and `supplier_name` (null for income), `currency`, `typical_amount_minor` (median net per bill, or for a monthly charge paying an open loan the loan's payment due this month; negative for expenses), `typical_day`, `due_month` (YYYY-MM), `expected_by`, `months_seen`, `last_doc_date`, `last_amount_minor` (the last bill's net), `project_id`, `project_name`, `category_id`, `category_name`, `source` (`auto`: the rule found it; `user`: the owner marked it), `pace` (`month`, `2months`, `quarter` or `year`), `pace_source`, `alert_key` and `suggestion`: `null`, or `{ "party_id", "party_name", "transaction_id", "doc_date", "amount_minor" }`, a supplier (or customer) that may be this one under another name, first seen in the due month or the month before, with an alike name and its newest line within 50% of the usual amount ([0179](../decisions/0179-recurring-match.md)). Ask the user, then [answer_recurring_match](#answer_recurring_match). A charge with an unanswered handover (`get_expected_months` `handover`, [0255](../decisions/0255-recurring-handover.md)) is left out: it is not late, its payment came this month under another party; ask the user, then [answer_recurring_handover](#answer_recurring_handover). A supplier or customer whose lines go to more than one project is one recurring charge per project ([0185](../decisions/0185-recurring-charge-per-project.md)): each has its own usual amount, day and state, and `project_id` is its project; a line not filed yet counts with the project whose latest amount is closest. The `alert_key` of such a charge adds `:<project_id>` (`:none` for its lines with no project); a party with one charge keeps the key it had.

### get_forecast

`month` (`YYYY-MM`, default this month in Israel time, or `today`'s month when `today` is given; up to the forecast's last month, 12 months after this one, [0260](../decisions/0260-forecast-any-month.md): a later month is refused with `validation` before any read) and an optional `today` (`YYYY-MM-DD`, default today in Israel time; it goes to `month_forecast` as `p_today`, the day the charges are counted as due or seen against). Read tool (FLOW-141). The month-end forecast (צפי): `data` has `month`, `base_currency` (the company's currency, decision 0147; the items and the cash net are in it), `income[]` and `expense[]` (largest first; `key`, `direction`, `kind` (`recurring`, `invoice` or `added`), `pace` (a recurring charge's or an added line's: `once`, `month`, `2months`, `quarter` or `year`; `null` for an invoice), `name`, `currency`, `usual_minor`, `minor` (the figure the forecast uses, unsigned), `day`, `description` (an invoice's own description, such as "Invoice #1043", or null for a recurring charge; added with FLOW-141), `due_on`, `moved_out`, `overridden`, `category_id` (the recurring charge's usual category or the invoice's own, else null)), `small` (recurring charges under 100 units of the currency: `count`, `total_minor`, `items`), `moved[]` (moved to next month, not counted), `income_total_minor`, `expense_total_minor` (both unsigned; small included in the expenses) and `changed` (how many items were changed), `cash_net_minor` (this month's cash net in `base_currency`, the same figure Home starts from) and `big_number_minor` (Home's number: `cash_net_minor` plus `income_total_minor` minus `expense_total_minor`). Both are `null` when the month is not the newest cash month. The recurring items are the parties due this month and not yet seen: from `next_due_month`, every pace months, a late one included, so a yearly or quarterly charge shows only in its due month ([0199](../decisions/0199-recurring-cycle-usual-amount.md)). A charge with an unanswered handover (`get_expected_months` `handover`, [0255](../decisions/0255-recurring-handover.md)) is left out: its payment came this month under another party and is already in the cash, so it counts once. The projects' forecast edits of the month count too ([0240](../decisions/0240-month-end-forecast-counts-project-edits.md), `company_forecast_edits_for`): a line added to a project's forecast is an item (`kind` `added`, `key` `added:<edit id>`) until the bank line that came as it is in; a recurring charge removed from its project's forecast is not listed (a charge with no project takes the overhead project's edits); a changed amount is its `usual_minor`. Since FLOW-1312 the database builds it: `month_forecast` (FLOW-1313: `expected_months`, `list_unpaid`, `forecast_overrides_for`, `company_forecast_edits_for` and the company currency in one read) and `cash_months` for the cash net. The tool puts back what that answer leaves out (an item's currency is the company's, `expected_on` null, `late_days` 0, a missing field null) and sorts the lists as before (amount, then name in Hebrew order), so the answer reads as it did when the tool built it from four reads. A failed read, or an answer with no currency, is `refused`.

### get_company_forecast

`months` (required: one or more `YYYY-MM`, each once, from next month to 12 months after this one in Israel time, [0260](../decisions/0260-forecast-any-month.md)), `detail` (`totals`, the default, or `rows`; `rows` takes **one month only**) and an optional `today` (`YYYY-MM-DD`, default today in Israel time; the horizon counts from it). Read tool (FLOW-1312). `company_forecast` (FLOW-1307, FLOW-1318) as it answers, the figures of Home's future months, the Projects tab and the company forecast pages: `today`, `currency` (the company's; every amount is in it) and `months[]` in the order asked, each with `month`, `income_minor`, `expense_minor`, `net_minor` (profit terms, the parts summed), `cash_only_minor` (the loans' cash no row holds: the cash view's expense is `expense_minor` plus it), `projects` (how many projects have a row), `general` (true when the general costs have a row) and `income` (`rows`, `recurring`, `rent`, `name`), and `income` over every month asked (each stream once). With `rows` (one month) each month also has `parts[]` (`project_id`, `income_minor`, `expense_minor`, `cash_only_minor`, `average_months`, `rows[]`, `removed`, `arrived`, `loan_cash[]`; the general costs have no `project_id` and are always listed) and `skipped[]`, and the answer has `split_keys`. A row is `key`, `kind`, `direction`, `name`, `date`, `minor` (signed), `category_id`, `was_minor`, `pace`. A null field is left out; rows come by key, then the owner's added lines in the order they were added, so sort them yourself. A bad month, a repeated month, `rows` for several months or a bad `detail` is refused with `validation` before any read; the database's own refusals map the same way (22023 `validation`, 42501 `forbidden`, anything else `refused`). The old reads, `get_company_next_month_inputs` and `get_expected_months`, stay and answer as before.

### get_project_forecast_edits

`project_id`, `month` (`YYYY-MM`, up to the forecast's last month, 12 months after this one in Israel time; a later month is refused with `validation` before any read, [0260](../decisions/0260-forecast-any-month.md)). Read tool ([0186](../decisions/0186-project-forecast-edits.md)). A project's edits of its forecast for that month (ProfitNext; the app's צפי page takes `?month=` for any month of the forecast), from `project_forecast_edits_for`. The forecast itself is the project's recurring charges (`get_expected_months` with `project_id`; a loan payment is left out), each open loan's interest and escrow for the month as the loan page's next payment shows it, from the balance in the books (the schedule recast from `list_loans`' `balance_minor` from the payment due today or later, so it can differ from `get_loan_schedule` after an extra principal payment; rows keyed `avg:<category_id>` of the loan's interest and escrow categories, [0190](../decisions/0190-project-forecast-loan-rows.md)) and the six-month average of every other expense category (`get_project_categories`). `data`: `project_id`, `month`, `edits[]`, the edits that apply to that month: `id`, `kind` (`change`: the row's amount becomes `amount_minor`; `remove`: the row is out from `start_month` on, until it is restored; `add`: a line of `category_id` / `category_name` with `direction` and `amount_minor`, its row key `add:<id>`), `row_key` (`rec:<direction>:<party_id>` for a recurring charge, `avg:<category_id>` or `avg:none` for an average, `add:<id>` for an added line), `amount_minor` (unsigned; the row keeps its sign), `pace` (`once`, `month`, `2months`, `quarter`, `year`) and `start_month`. An `add` also has `matched_transaction_id`: the bank line that came as it in that month, or null ([0187](../decisions/0187-forecast-line-match.md)); the app leaves such a line out of the month's totals. A paced edit applies every pace months from `start_month`; for one row the latest start wins. Another company's project reads as no edits.

### get_company_next_month_inputs

Optional `today` (`YYYY-MM-DD`, default today in Israel time). Read tool (FLOW-216, [0197](../decisions/0197-company-next-month.md)). `company_next_month_inputs` as it returns it: `today`, `month` (next month, `YYYY-MM`), `overhead_project_id`, `projects[]` (each active project but the overhead one: `project_id`, `categories[]` with `id`, `name`, `currency`, `months_minor`), `general[]` (the months of the expense lines with no project or under the overhead project, less the lines of a recurring charge a project's part counts), `edits[]` (next month's edits, each with `project_id`, in `get_project_forecast_edits`' shape) and `rest_edits[]` (every edit that applies to a month of the forecast, next month to 12 months after this one ([0200](../decisions/0200-company-profit-year-and-since-start.md), widened by [0260](../decisions/0260-forecast-any-month.md) from the rest of the year), each `add` with `matches`, its matched bank line by month for those months) and `skips` (FLOW-1195: an object by month, `YYYY-MM`, next month to 12 months after this one, of the forecast item keys taken out of that month alone, the `moved_out` ones in `item_key` order; a month with none has no key, and that month's forecast leaves those items out).

Any later month of the forecast is built the same way from the same reads ([0260](../decisions/0260-forecast-any-month.md), as Home and `/forecast/next?month=` show it): the charges due that month by their pace and `next_due_month`, the loans' rows for that month, the same six-month averages, and the `rest_edits` that apply to that month, an added line's `matched_transaction_id` being `matches[month]`.

The company's next month, as Home's החודש הבא card, the Projects tab and the company profit page show it: for each project in `projects`, its charges from `get_expected_months` (`months: 2`, no `project_id`) with that `project_id` (a charge that pays a loan left out), its open loans' interest and escrow for the month (`get_loan_schedule`), one six-month average per expense category of its months that no charge or loan fills, then its edits; the same for the general costs, from the charges and loans with no project or under `overhead_project_id`, the `general` months and the overhead project's edits; sum the parts. That is profit terms, in the company's currency. Home and Projects show it in cash terms ([0196](../decisions/0196-next-month-forecast-card-and-chart.md)): each part adds its loans' principal due next month; a project row's צפי figure is its part's cash net, the overhead row's the general costs'.

### get_expected_months

`expected_months`, optional `months` (1 to 13, default 3: 13 is this month and the forecast's 12, [0260](../decisions/0260-forecast-any-month.md)) and `project_id` ([0131](../decisions/0131-jev-patterns.md)). `recurring[]` lists every charge whatever `months` is, so any month of the forecast can be built from it. Read tool. Output `data`: `today`, `project_id`, `months[]` (`month` YYYY-MM, `open`, `by_currency[]` with `currency`, `income_minor`, `expense_minor`; expenses negative) and `recurring[]` (`direction`, `party_id`, `name`, `currency`, `typical_amount_minor`, `typical_day`, `months_seen`, `seen_this_month`, `project_id`, `category_id`, `source`: `auto` or `user`, `pace`, `next_due_month`, `pays_loan`, `handover`). A party counts in its due months: from its next due month (this month when it is late), every pace months. `handover` ([FLOW-1037](../backlog/TASKS.md#flow-1037), [0255](../decisions/0255-recurring-handover.md)) is `null`, or, for a charge due this month with no line yet, the line that seems to be its payment under another party (`party_id`, `party_name`, `transaction_id`, `doc_date`, `amount_minor`): a posted line this month, up to today, with the charge's project, direction and currency, within 2% of its usual amount, from a party with no posted line on that project before this month (a loan moved to a new servicer). A split line counts by its parts, each on its own project, as the recurring charges read it ([0189](../decisions/0189-recurring-split-parts-usual-amount.md)): a part on the project is a candidate (with the part's amount), and an earlier part on it is an earlier line; the nearest amount wins, then the latest line, and a party already answered for the charge is not offered again. A charge with no project never has one. Until the user answers with [answer_recurring_handover](#answer_recurring_handover), this month's `by_currency` and the month forecast leave the charge out. With `project_id`, only parties whose usual project it is. A projection from past months, not booked lines.

### get_recurring_changes

`recurring_changes`, or `project_recurring_changes` with `project_id` ([FLOW-415](../backlog/TASKS.md#flow-415), [0172](../decisions/0172-recurring-charges.md), [FLOW-441](../backlog/TASKS.md#flow-441)). Optional `project_id`: each party is measured on that project's own share of its lines (a split line counts for its parts on the project), so `amount_minor`, `typical_amount_minor`, `change_percent` and `transaction_id` are the project's; another company's project is refused. Read tool. Output `data.changes[]`: recurring suppliers and customers whose posted lines this month so far ([0184](../decisions/0184-pending-bank-lines-hidden.md)) differ from their usual amount by 20% or more, either way, largest change first, less what the token's user dismissed in the app. Each has `direction`, `party_id`, `party_name`, `supplier_id`, `supplier_name` (null for income), `currency`, `amount_minor` (this month's net so far, negative), `typical_amount_minor`, `change_percent` (signed and rounded: `38` is 38% more than usual, `-30` is 30% less), `typical_day`, `transaction_id` (the month's latest line), `project_id`, `project_name`, `category_id`, `category_name`, `source`, `pace`, `changed` and `alert_key`. A supplier or customer whose lines go to more than one project is one recurring charge per project ([0185](../decisions/0185-recurring-charge-per-project.md)): each has its own usual amount, day and state, and `project_id` is its project; a line not filed yet counts with the project whose latest amount is closest. A split line counts only the charge's own parts ([0189](../decisions/0189-recurring-split-parts-usual-amount.md)): of its parts for a project, the one in the line's own category, else the largest; a part in a kept-out category (a deposit, loan principal) never counts, and a part for another project counts for that project's charge. `typical_amount_minor` is the owner's usual amount when set ([set_line_usual_amount](#set_line_usual_amount)).

### get_recurring_this_month

`recurring_this_month`, no arguments ([0175](../decisions/0175-recurring-pace-dismissals.md)). Read tool. Output `data.arrived[]`: every recurring supplier and customer seen this month (the app's הגיעו החודש), with the fields of `get_recurring_changes`; `changed` is true at 20% or more either way. Nothing is left out for dismissals. Expenses first, then by name. A supplier or customer whose lines go to more than one project is one recurring charge per project ([0185](../decisions/0185-recurring-charge-per-project.md)): each has its own usual amount, day and state, and `project_id` is its project; a line not filed yet counts with the project whose latest amount is closest.

### get_recurring_schedule

`recurring_schedule`, no arguments (FLOW-447, [0175](../decisions/0175-recurring-pace-dismissals.md)). Read tool. Output `data.schedule[]`: every recurring supplier and customer of the company with its `state` this month: `arrived` (seen), `late` (past its expected day, as `get_missing_bills`), `soon` (due this month) or `later` (its next month is after this one). Each row has `direction`, `party_id`, `state`, `party_name`, `currency`, `typical_amount_minor` (expenses negative), `typical_amount_source` (`owner`: set with [set_line_usual_amount](#set_line_usual_amount); `computed`: the median of its months, or for a monthly charge paying an open loan the loan's payment due this month ([0283](../decisions/0283-loan-charge-follows-schedule.md))), `amount_minor` (only when arrived), `typical_day`, `pace`, `next_due_month` (YYYY-MM), `expected_by`, `project_id`/`project_name`, `category_id`/`category_name` and `ends_on` (the owner's end date, [set_line_end_date](#set_line_end_date), or null). Read only; nothing is left out for dismissals. A supplier or customer whose lines go to more than one project is one recurring charge per project ([0185](../decisions/0185-recurring-charge-per-project.md)): each has its own usual amount, day and state, and `project_id` is its project; a line not filed yet counts with the project whose latest amount is closest.

### list_recurring_amount_changes

`recurring_amount_changes`, no arguments ([FLOW-1436](../backlog/tasks/FLOW-1436.md), [0282](../decisions/0282-recurring-loan-identity.md)). Read tool, any member. Output `data.changes[]`: the recurring charges whose payment this month differs from their usual amount by more than 1% or 5 units of the currency, whichever is larger (`get_recurring_changes` waits for 20%), past a charge's first month, less the alerts the token's user dismissed in the app. A line split to a loan counts for the loan's charge (the loan's payee: its first, or one the owner marked recurring or moved the loan to) whatever payee name the bank gave it. Each change: `direction`, `party_id`, `party_name`, `currency`, `project_id`, `project_name`, `transaction_id` (the month's latest line), `doc_date`, `amount_minor` (this month's net so far, negative for expenses), `typical_amount_minor`, `typical_amount_source` (`owner` or `computed`), `difference_minor` (signed: positive is more than usual), `change_percent`, `suggested_usual_minor` (this month's amount, unsigned), `line_count`, and for a loan payment `loan_id`, `loan_name`, `components[]` (`part`: interest, principal, escrow or fees; `amount_minor`; `previous_minor`, the loan's previous payment's part; `scheduled_minor`) and `changed_part`: the part whose change is at least 90% of the difference, else null. Largest difference first, at most 500; `data.has_more` is true when there are more ([FLOW-876](../backlog/tasks/FLOW-876.md)). Ask the user: to update from this month, `set_line_usual_amount` with `transaction_id` and the suggested amount in major units; a loan's escrow from a date is the loan's own setting. A one-off needs no write.

### get_line_recurring

`payment_recurring`, `transaction_id` required ([0172](../decisions/0172-recurring-charges.md)). Read tool. Output `data`: `{ "transaction_id", "party", "recurring", "override", "detected", "typical_day", "typical_amount_minor" }`. `party` is the line's supplier (expense) or customer (income) with `direction`, `id`, `name`, `currency`, or `null` when it has neither. `recurring` is what counts: `override` (the owner's switch, `null` when the rule decides) and otherwise `detected` (the rule alone). `typical_day` and `typical_amount_minor` are `null` when not recurring. `pace` is what counts, `pace_override` the owner's (`set_line_pace`), `detected_pace` the rule's, and `next_due_month` (YYYY-MM) when the next bill is due. `typical_amount_source` is `owner` when the usual amount is the owner's ([set_line_usual_amount](#set_line_usual_amount)), `computed` otherwise, `null` when not recurring; `owner_amount_minor` is the owner's amount on the line's charge (positive) or `null`. Another company's line is `refused`. A line of a party split by project reads its own project's charge ([0185](../decisions/0185-recurring-charge-per-project.md)), and `override` and `pace_override` are the owner's words that apply to that charge ([0188](../decisions/0188-recurring-switch-per-charge.md)): its own, else the party-wide word set before 0188 (not recurring ends every charge, recurring makes the main charge recurring, its pace is every charge's).

### get_line_charges

`party_charges`, `transaction_id` required ([0178](../decisions/0178-party-charges.md)). Read tool. Output `data`: the line's charges from the same supplier (expense) or customer (income) in its currency and context (the same loan when the line pays one, else the same project and category), as the app's "לעומת הרגיל" sheet shows them. `party` as in `get_line_recurring` (`null` with no party, and then empty lists). `month` (YYYY-MM) is the line's; `month_amount_minor` the context's total that month. `typical_amount_minor` is the recurring charge's usual amount when it recurs and every line of the line's project is in this context (`typical_source: "recurring"`), else the median of its earlier complete months when it has at least 2 of the last 6 (`"earlier_months"`), else `null`. `change_percent` is signed and rounded, by size (92 is 92% more than usual; for income, a negative one is less money in). `others` counts its other charges in the last 24 months. `months[]` are the 6 months up to the line's, oldest first (`month`, `amount_minor`); `charges[]` the 12 newest posted ones (`id`, `doc_date`, `amount_minor`; a line still pending at the bank is not one, [0184](../decisions/0184-pending-bank-lines-hidden.md)). Expenses are negative. Another company's line is `refused`. A split line counts only its own part in the context (its project and category), never the whole transfer, and the recurring usual amount is the owner's when set ([0189](../decisions/0189-recurring-split-parts-usual-amount.md)).

Jev labels new lines right after a Mercury sync that stored any (the sync calls it, FLOW-1027), and otherwise within about 5 minutes, up to `daily_call_cap`. It only suggests a project and category on the review card; it never approves a line ([0084](../decisions/0084-jev-auto-prefill.md)). A line Jev failed on waits 6 hours (a day from the third failure) before it is sent again.

## Property returns · FLOW-450

A property's returns the way *Real Estate by the Numbers* analyses a rental, with the lines behind every figure ([0244](../decisions/0244-property-returns.md)). Nothing is guessed: a figure whose input is missing is `null`, and `missing` names the input.

### get_property_returns

```json
{ "project_id": "8c1a0b2e-1111-4000-8000-000000000001", "from": "2026-01-01", "to": "2026-12-31" }
```

`from` and `to` are both given or neither (default: the last 12 months to today, Israel time). Amounts are minor units of the project's investment currency; lines in another currency are left out and their currencies listed in `other_currencies`. It reads cash lines only: posted, paid lines filed to the project and its share of shared lines, as the cash view counts them, so a journal entry such as depreciation is not in it ([0245](../decisions/0245-returns-from-the-lines.md)).

- `first_rent`: the first rent payment. Before it the owner is still investing; from it on the property earns.
- `statement` (from the first rent on): `income_minor`, `opex_minor`, `noi_minor` (income + opex), `debt_service_minor` (a loan payment's principal, interest and fees), `capex_minor` (categories with `set_category_rehab` `true`), `cash_flow_minor` (NOI + debt service + CapEx; the book puts CapEx below NOI), `before_rent_minor` (the period's costs before the first rent, not in the cash flow), `not_counted_minor` (the period's kept-out lines), then `lines` and `by_category` per line: `income`, `opex`, `debt_service`, `capex`, `holding`, `renovation`, `acquisition`, `financing`. Costs are negative.
- `equity.money_in_minor`: the money in the deal from the real lines, `-(acquisition + renovation + holding + financing + shortfall)`, with `money_in_parts`: `acquisition_minor` (kept-out costs at any time: the purchase, closing), `renovation_minor` (rehab categories before the first rent), `holding_minor` (every other cost before the first rent: interest, insurance, utilities), `financing_minor` (kept-out income at any time: the net loan proceeds, closing refunds), `shortfall_minor` (the running cash flow since the first rent, all time, when below zero, else 0: what the owner added to cover losses; FLOW-1025, decision 0251). Loan costs held back at closing count through the net proceeds, and a cash-out refinance lowers it. `all_cash_out` is true when it is 0 or less; then `cash_on_cash_bp` and `total_bp` are null, and `cash_out_cover_months` is, with a negative cash flow in the period, the whole months of that cash flow at its yearly pace the cash still out covers (else null). Also `equity_today_minor` (value − loan balance) and `forced_equity_minor` (ARV − purchase − rehab).
- The purchase is the acquisition lines plus any loan paid out at closing without passing through the bank (a Sub2 mortgage taken over, or a lender who paid the title company: a loan starting 30 days before to 75 days after the closing, the largest purchase line, with no proceeds line of 80% of it or more), listed in `inputs.taken_over_minor` and `inputs.taken_over_loans` (`loan_id`, `name`, `principal_minor`, `closing_paid_minor`, `draws_minor`, `counted_minor`) ([0246](../decisions/0246-sub2-price-and-one-unit.md)); each counts what it paid at closing, set with `set_loan_closing_paid` ([0250](../decisions/0250-returns-in-service.md)), else its principal less `draws_minor`, the draws it paid into the bank: loan proceeds after its start, up to its payoff and before the first rent, in a category posting to a liability account that is not a renovation refund, and not another loan's proceeds; draws lent on top of the principal, shown by principal paid back above it up to 30 days after the payoff, are not taken off ([0269](../decisions/0269-loan-draws-not-the-price.md)); or the typed `purchase_minor` when there are no purchase lines. `inputs.purchase_source` is `lines` or `typed`. The money in stays cash only.
- `inputs.units` is 1 until the owner sets it (`inputs.units_default` true), so `cash_flow_per_unit_month_minor` is always there.
- `sources`: `cash_flow_minor`, `principal_minor`, `appreciation_minor` (the value on or before `to` less the value on or before `from`, or the first value recorded in the period when none precedes it, from `project_values`; one value alone is `value_history` missing), `tax_savings_minor` ((purchase + rehab − land) ÷ 27.5 years × the tax bracket, for the days in service: from the first rent, none before it), `depreciation_year_minor`, `building_minor`, `total_minor` (the four added, a missing one left out) and `total_bp` (per year, on the money in).
- `metrics`: `cash_on_cash_bp` and `cap_rate_bp` (per year, basis points), `dscr_milli` (NOI ÷ debt service × 1000), `cash_flow_per_unit_month_minor`. When the first rent falls inside the period, `cash_on_cash_bp`, `cap_rate_bp` and `cash_flow_per_unit_month_minor` scale to a year over the days since it, not the whole period: top-level `earning_days` (the days they cover) and `annualized_from` (the first rent, null when they cover the period) say so ([0249](../decisions/0249-returns-from-first-rent.md)). Months empty after the first rent still count; `total_bp` scales the same way ([0250](../decisions/0250-returns-in-service.md)). Top-level `few_earning_days` is true when they scale from fewer than 60 days: the figures are still given, and the app shows them as "מעט נתונים" ([0253](../decisions/0253-sixty-days-before-a-year.md)).
- `deal` (FLOW-1068, [0261](../decisions/0261-roi-and-deal-metrics.md)): `selling_cost_bp` (the costs of selling as basis points of the ARV, from `set_project_investment`; 800 when not set, then `selling_cost_default` is true), `selling_cost_minor` (ARV × the selling cost), `holding_minor` (the holding costs, all time, that rehab does not already count; negative; a refinance closing's costs other than interest (the new loan's costs, taxes, insurance, escrow) are the rental's and left out, the old loan's payoff interest stays, [0270](../decisions/0270-refinance-costs-not-holding.md)), `net_profit_minor` (a renovation's profit at the sale: ARV − selling costs − purchase − rehab − the holding costs rehab does not already count; null without an ARV, a purchase or rehab), `acquired_on` (the first purchase line's date), `held_days` (from it to `to`), `life_cash_flow_minor` (the cash flow since the first rent, all time), and the IRR's flows (FLOW-1069): `irr_out_minor` (what went in, negative), `irr_in_minor` (what came back), `irr_terminal_minor` (the last flow, at `to`: equity today, or with no value the ARV less the selling costs and the loans) and `irr_dates`.
- More `metrics` (FLOW-1068), each null when an input it needs is missing: `roe_bp` (the total return for a year ÷ `equity_today_minor`), `roi_since_purchase_bp` ((cash back + equity today − money in) ÷ money in; cash back is `life_cash_flow_minor` when above zero), `equity_multiple_milli` ((cash back + equity today) ÷ money in × 1000), `break_even_occupancy_bp` ((operating expenses + loan payments) ÷ income), `expense_ratio_bp` (operating expenses ÷ income), `grm_milli` (purchase ÷ the income for a year × 1000), `ltv_bp` (loan balance ÷ value); for a renovation `flip_roi_bp` (net profit ÷ money in), `flip_roi_year_bp` (that × 365 ÷ `held_days`), `arv_margin_bp` (net profit ÷ ARV), `rule_70_minor` (ARV × 70% − rehab − purchase; below zero the price was over the 70% rule) and `break_even_sale_minor` (the sale price that leaves no profit after the selling costs); `irr_bp`, the IRR since the purchase (XIRR, actual/365) on every dated line of the property from the first purchase line, with `irr_terminal_minor` as the last flow (null without a purchase line, a value or an ARV, or a rate).
- `missing` lists `purchase`, `value`, `value_history` (no value on or before `from`), `land`, `tax_bracket`.

Another company's project is `not_found`.

### get_property_return_lines

```json
{ "project_id": "8c1a0b2e-1111-4000-8000-000000000001", "line": "holding", "category_id": null, "limit": 50, "offset": 0 }
```

The lines behind one figure, newest first. For the period (`from`, `to` as above): `income`, `opex`, `debt_service`, `capex`, `principal` (the principal parts alone), `before_rent` (holding and renovation in the period) or `not_counted` (acquisition and financing in the period). For all time: `acquisition`, `renovation`, `holding`, `financing`, `money_in` (the four together), `rehab` (the building cost) `deal_holding` (the holding costs a renovation's net profit counts, `deal.holding_minor`: holding lines rehab does not count, a loan's principal left out; FLOW-1071), `irr_out` or `irr_in` (the IRR's cash from the first purchase line to today: every line below zero, or above it; `deal.irr_out_minor`, `deal.irr_in_minor`; FLOW-1069). `category_id` narrows to one category. Output: `rows[]` (`transaction_id`, `description`, `supplier_name`, `category_id`, `category_name`, `date`, `amount_minor` signed as in `get_property_returns`, `parts`: the loan parts in it, `shared`), `has_more`, and `total_minor` and `count` for the whole figure. `limit` is 1 to 200 (default 50). An unknown `line` is `validation`; another company's project is `not_found`.

### set_tax_bracket

```json
{ "idempotency_key": "tax-1", "tax_bracket_percent": 24 }
```

Sets the owner's marginal income tax bracket (owner only), a percent from 0 to 100 with at most two decimals; `null` clears it. `get_property_returns` uses it for the tax savings of depreciation. Output `data`: `id` (the company), `tax_bracket_bp` (2400 = 24%), `prior`, `undo_kind: "tax_bracket"`. Undo, with the company id, puts the prior bracket back; it is `conflict` once the bracket was changed again.

### set_land_account

```json
{ "idempotency_key": "land-1", "account_id": "<asset account id from list_accounts>" }
```

Names the balance-sheet account that holds each property's land (owner only; an asset account that is not archived, else `account not found`; `null` unlinks), [0248](../decisions/0248-land-from-books.md). `get_property_returns` then reads a property's land from its postings to that account (posted, not removed, the legs filed to the property, as `get_account_lines` shows them), `inputs.land_source: "books"`, unless a land value was typed with `set_project_investment` (`land_source: "typed"`, which wins). `inputs.land_account` names the account. Until one is named, `inputs.land_suggestion` (`account_id`, `name`, `amount_minor`) offers an asset account whose name says land (קרקע or land, not improvements) with a balance on the property. Output `data`: `id` (the company), `land_account_id`, `prior`, `undo_kind: "land_account"`. Undo, with the company id, puts the prior account back; it is `conflict` once it was changed again.

### set_loan_closing_paid

```json
{ "idempotency_key": "close-1", "loan_id": "<loan id from list_loans>", "closing_paid": 174075 }
```

Sets what a loan paid at closing, from the settlement statement (HUD-1), in major units (owner only; 0 to the loan's principal, else `validation`; `null`, the default, counts the principal less the draws it paid into the bank ([0269](../decisions/0269-loan-draws-not-the-price.md)); an unknown or another company's loan is `loan not found`), [0250](../decisions/0250-returns-in-service.md). A loan paid out at closing without passing through the bank counts this amount into the purchase price in `get_property_returns`, so a hard-money loan's renovation holdback is not counted as the price; the settlement statement's "Loan Amount" less its "Lender Hold Back" is the amount to set. Output `data`: `id` (the loan), `closing_paid_minor`, `prior`, `undo_kind: "loan_closing_paid"`. Undo, with the loan id, puts the prior amount back; it is `conflict` once it was changed again.

### confirm_loan_review

```json
{ "idempotency_key": "loan-review-1", "loan_id": "<loan id from list_loans>" }
```

Confirms a loan's payments that wait for a check (`list_loans` `flagged_parts`) as correct: the app's הפרטים נכונים (owner or editor; FLOW-1423). A payment waits when a bank re-sync changed its line or currency, or its principal went past the loan's balance. Each waiting payment whose parts still pass the loan rules (they add up to the line, in its currency, within the balance, not after the loan closed) is cleared, so its parts count in the balance, the P&L and the reports again; one the rules refuse keeps waiting and is counted in `left` (its parts need fixing: the app's עריכה, or `detach_loan_payment` then `attach_loan_payment`). Removed and void lines are not counted. While the books are closed over a waiting payment the whole call is refused (`the books are closed through YYYY-MM-DD`) and nothing is cleared. Another company's loan or an unknown id is `not_found`; a viewer is `forbidden`. Output `data`: `loan_id`, `confirmed`, `left`, `transaction_ids` (the payments confirmed), `undo_kind: "loan_review"` and `id` (the write's id); both are null when nothing was confirmed, and nothing is kept to undo. Undo, with that id, puts those payments back to waiting; it is `conflict` once any of them was removed, waits again, or has other parts since, and is refused while the books are closed over one of them.

## Member share report · FLOW-1117

Decision [0263](../decisions/0263-member-share-report.md). The app's דוח שותף and these tools compute the same figures with `packages/shared/src/member-share.ts`. Rates are parts per million (6.125% is `61250`); spreads, ownership and percentages are basis points.

### get_member_report

No input. Output `data`: `config`, the company's setting or `null` before the first `set_member_report` (`members`, `assumptions`, `rate_rule`, `quotes`, `yields`, `quote_date`, each left out until set); `properties`, each active project with a value or an open loan, not the overhead project (`project_id`, `name`, `currency`, `value_minor`, `value_date`, `selling_cost_bp` or `null`, `loan_balance_minor` of its open loans in its currency, `loans_other_currency`, and FLOW-1124's `all_in_minor` with `purchase_minor`, `rehab_minor` and `holding_minor` as its investment page counts them, `null` without a purchase or without a renovation figure in its currency); `loans`, the company's open loans (`loan_id`, `name`, `kind`, `project_id`, `currency`, `balance_minor`), demand loans first, for the members' `loan_ids`; `treasury_yields`, the US Treasury's daily par yields (FLOW-1119: `on_date`, `y5_ppm`, `y10_ppm`), fetched every four hours from the Treasury's daily CSV, from two weeks before the earliest quote date to today; `can_edit` (the owner).

### get_member_share

```json
{ "member": "Member A" }
```

`member` is optional (a name, any case; unknown is `not_found`). Output `data` (amounts in minor units of `currency`, before tax): `properties[]` (`saleNetMinor` = value − selling costs − open loans, of which `memberLoanMinor` are the members' and `bankLoanMinor` the rest; `allInMinor` (purchase + renovation + holding) and `profitMinor` = value − selling costs − all-in, `null` without the all-in; `newLoanMinor` at the loan to value, `closingMinor`, `cashOutMinor` = new loan − loans − closing, `refinances` when it is above zero, `paymentMinor` at `rate.paymentPpm` over the term), `missing[]` (left out: `value`, `currency`, `loan_currency`), `profitMissing[]` (the properties the profit leaves out, `reason` `purchase` or `rehab`: no renovation figure in its currency), `memberLoans[]` (each member's loan the report repays: `loanId`, `name`, `member`, `projectId` or `null` for the company's own, `balanceMinor`), `totals` (FLOW-1124: `equityMinor` = value − selling − `bankLoanMinor` − `memberLoansMinor`, what the members split; `profitMinor` with `allInMinor`, `profitValueMinor` and `profitSellingMinor` of the properties with an all-in; the refinance totals count the refinanced properties only; `payoffMemberLoansMinor` is the members' loans within `payoffMinor`), `assumptions` (defaults 75% loan to value, 2% closing, 30 years; selling cost 8% where a property has none), `rate` (`quoteDate`: `quote_date`, else the latest quote's; `yieldDate`: that day or the closest one before it with a yield; `yieldSource`: `manual` (typed in the setting, which wins for its date and tenor) or `treasury` (fetched); `yieldPpm` for `tenorYears` 5 or 10, default 10; `expectedPpm` = yield + `spreadBp` × 100, default 150; `paymentPpm`: expected, else the best quote), `quotes[]` with `effectivePpm` (points spread over six years), `diffPpm` and `verdict` (on the quoted rate, not the effective one: `good` at or under expected, `near` within 2500, `high`), `members[]` (`name`, `ownershipBp`, `saleMinor` their part of `equityMinor`, `loansMinor` their own loans repaid, `saleTotalMinor` the two, `profitMinor`, `refinanceMinor`, and FLOW-1129's `refiLoansMinor`, their own loans on the refinanced properties which the refinance pays off to them, and `refiTotalMinor` the two) and `ownershipSet`.

### get_member_projection

```json
{ "years": 10, "member": "Member A" }
```

FLOW-1126, decision 0264. `years` (1 to 10) is the refinance year, else the setting's `projection.years`, else 10; `member` is optional (a name, any case; unknown is `not_found`). Each property starts from `get_member_projection_inputs` (the scheduled rent, the median of the last three full months; the last 12 full months of opex by category; units; each open loan's terms) as of `asOf`, the last full month. Output `data`, before tax, in minor units of `currency`:
- `properties[]`, each with `years[]`: `rentMinor`, `vacancyMinor` (monthly rent × empty months × 12 ÷ average stay), `turnoverMinor` (units × cost × 12 ÷ stay), `costs` by type (`tax`, `insurance`, `hoa`, `other`; repairs are left out, maintenance replaces them; a partial year is scaled to 12), `maintenanceMinor`, `capexMinor`, `noiMinor`, `debtServiceMinor` (scheduled principal and interest, no escrow), `cashFlowMinor`, and `valueMinor` and `balanceMinor` at the year's end. Each property also has `refi` (`newLoanMinor`, `payoffMinor`, `memberLoansMinor`, `closingMinor`, `cashOutMinor`, `refinances`, `debtServiceMinor`).
- `totals[]`: the same per year for the portfolio.
- `refi`: for year N, with `companyLoansRepaidMinor` (the company's own member loans, repaid first), `splitMinor`, `ratePpm` and `rateIsToday`, and `dscrMilli`.
- `members[]`: `cashShareMinor`, `loansBackMinor`, `totalMinor`, and `cashFlowMinor` (their part of the cash flow until then).
- `missing[]`: `value`, `currency`, `loan_currency`, `rent`.
- `assumptions`: each assumption as used.

### set_member_report

```json
{ "idempotency_key": "mr-1", "members": [{ "name": "Member A", "ownership_bp": 5000 }, { "name": "Member B", "ownership_bp": 5000 }], "rate_rule": { "tenor_years": 10, "spread_bp": 150 } }
```

Owner only. Name at least one part: `members` (up to 20, unique names; when any, `ownership_bp` adds up to 10000, else `ownership must add up to 100%`; `loan_ids`, up to 50 of `get_member_report`'s `loans` that member gave the company, each loan one member's; another company's loan is `validation`, a loan deleted since is ignored), `assumptions` (`ltv_bp` 0–10000, `closing_bp` 0–2000, `term_years` 1–40), `rate_rule` (`tenor_years` 5 or 10, `spread_bp` 0–1000), `quotes` (up to 50: `id` a new uuid, `lender`, `rate_ppm`, `points_bp`, `quoted_on`, `loan_type` `fixed`, `arm`, `dscr` or `other`, `project_id` of the company or `null` for all), `yields` (up to 400, one per `on_date`: `y5_ppm`, `y10_ppm`, `source` `manual` or `treasury`) and `quote_date`; and FLOW-1126's `projection`, the forecast's assumptions (`years` 1–10; `rent_growth_bp`, `tax_growth_bp`, `insurance_growth_bp`, `hoa_growth_bp`, `other_growth_bp`, `appreciation_bp` each −2000 to 3000; `maintenance_bp`, `capex_bp` 0–3000 of rent; `stay_months` 1–120; `empty_months_tenths` 0–120; `turnover_cost_minor` 0–10000000; `ltv_bp`, `closing_bp`, `rate_ppm` or `null` for today's expected rate, `term_years`; `by_year` `{series: {"1"…"10": bp}}` for rent, tax, insurance, hoa, other, appreciation; `category_types` `{category id: tax|insurance|hoa|repairs|other}`). A part named replaces that part whole (send every quote to keep it); a part left out stays; `null` clears it. Output `data`: `id` (the company), `config` (after), `prior`, `undo_kind: "member_report"`. Undo, with the company id, puts the setting before back; it is `conflict` once it changed again.

### refresh_treasury_yields

```json
{ "idempotency_key": "ty-1" }
```

FLOW-1122. Owner or editor. Asks for the US Treasury's 5 and 10 year yields now, instead of waiting for the `flow-treasury-yields` job, which runs every four hours. At most once every five minutes for everyone. Output `data`: `requested` (true, with `requested_at`), or false with `reason` `recent` (and the last `requested_at`) or `unavailable` (the server cannot reach the feed). The yields arrive within a minute; `get_member_report`'s `treasury_fetched_at` says when they were last stored and `treasury_requested_at` when they were last asked for. The yields are public market data, so there is no undo kind.

## Loans · cycle 5

Read tools use `mcp_list_loans` and shared schedule math. Writes use the same writer gate as cycle 4. Amounts in tool arguments are major units (decimal strings or numbers); responses include `_minor` integer fields. In a string, a comma or a space only separates thousands, with groups of exactly three and the same separator throughout (`1,234.50`, `1 234.50`); anything else (`"300,00"`, `"12,5"`, `"0,500"`) is `validation`, naming the argument and asking for a decimal point ([FLOW-1453](../backlog/TASKS.md#flow-1453)). The same holds for `set_line_usual_amount` and `search_expenses`. `annual_rate_percent` is the nominal rate (6.875 means 6.875%).

### list_loans

Input `{ "include_closed": true }` (optional, default `true`; `false` lists open loans only). Loans come in the saved order: by name until `reorder_loans` changes it, and a loan added since goes last ([0142](../decisions/0142-loan-delete-and-order.md)). Output `data.loans[]`: `id`, `name`, `currency`, `principal_minor`, `annual_rate_ppm`, `term_months`, `start_date`, `payment_minor`, `escrow_minor`, `balance_minor`, `flagged_parts`, `flagged_transaction_ids`, `project_id` and `project_name` (null when the loan has no project), `status` (`open`, `paid_off` or `closed`) and `closed_on` (the day it ended, null while open; [0122](../decisions/0122-loan-status.md)), and `interest_category_id`, `escrow_category_id`, `principal_category_id` with their `*_name` (the loan's own category per part, null for the default; [0128](../decisions/0128-loan-part-categories.md)), and `fees_category_id` with `fees_category_name` (the category for a payment's fees part when the attach names none, null when the loan names none; there is no default; [0130](../decisions/0130-loan-fees-installments.md)). `kind` (`amortizing`, `interest_only`, `balloon` or `demand`), `interest_only_months` (set only for `interest_only`), `amortization_months` (set only for `balloon`) and `rates[]` (`id`, `effective_date`, `annual_rate_ppm`, oldest first, `[]` when none; see `set_loan_rate`) ([0132](../decisions/0132-loan-kinds-rates.md)); `escrow_changes[]` (`id`, `effective_date`, `escrow_minor`, `note`, oldest first, `[]` when none; see `set_loan_payment`, [0281](../decisions/0281-loan-escrow-from-a-date.md)), and `payment_minor` and `escrow_minor` are those in force today (the latest change on or before today, else the loan's own); `rate_index` (`il_prime` or null) and `rate_margin_ppm` (the margin over it, may be negative, null when unlinked; see `set_loan_index`, [0160](../decisions/0160-loan-index-rates.md)); `refinanced_into_id` (the loan that replaced it in a refinance, null when none; see `set_loan_refinance`, [0214](../decisions/0214-loan-page-toasts-and-close.md)); a `demand` loan has `term_months` and `payment_minor` null. `payment_minor` is the monthly payment: on an `interest_only` loan whose `interest_only_months` equal the term it is the interest at the rate in force today (the latest `rates[]` row on or before it, else `annual_rate_ppm`) plus escrow, while the stored payment is the bullet the schedule's last row pays (FLOW-136). `flagged_parts` counts the loan parts waiting for review and `flagged_transaction_ids` lists their lines (sorted, each once, `[]` when none), leaving out lines that were removed or voided (FLOW-114); a flagged part does not lower `balance_minor` until the split is corrected in the app ([0121](../decisions/0121-loan-balance-checks.md)). `accrued_interest_minor` is what an open demand loan owes in interest today (`accrued_as_of`, the UTC day): interest earlier payments left unpaid plus what accrued since the last payment or the start, daily on actual/365, the same figure as `get_loan_schedule`'s `accrued.interest_minor`. It is null for the other kinds, whose interest is in the schedule rows, for a closed loan, and when the loan's payments could not be read ([FLOW-211](../backlog/TASKS.md#flow-211)). `category_switches[]` (`part`, `effective_date`, `category_id`, `category_name`, by part then date, `[]` when none) are the loan's dated category switches; see `set_loan_category_from` ([0227](../decisions/0227-loan-part-category-override.md)).

### get_loan_schedule

Input `{ "loan_id", "from": 0, "limit": 12, "as_of" }`. `limit` defaults to 12 and cannot exceed 600. Output `data`: `{ "loan_id", "kind", "from", "limit", "total", "rows" }` where each row has `date`, `payment`, `interest`, `escrow`, `principal`, `balance` (major strings) and matching `*_minor` fields.

Each row's interest uses the rate in force on its date: the latest `set_loan_rate` row on or before it, else the loan's own rate. When that rate differs from the rate the payment was set at, principal-and-interest is recast from that row over the months left to amortize (to the term, or to `amortization_months` for a balloon), so a rate rise never leaves the payment below the interest. An `amortizing` loan whose stored payment is below the term annuity (an implicit balloon, [0088](../decisions/0088-loans.md)) amortizes over the period that payment implies: the smallest number of months from the term on whose annuity is at or below the stored principal-and-interest, at most 600. It is recast over the months left in that period, so the payment moves with the rate and the balloon stays at the term. An `interest_only` loan's first `interest_only_months` rows pay interest and escrow only (when they equal the term, the last row also pays the principal); later rows use the stored payment. A `balloon` loan's row at the term pays the rest of the balance ([0132](../decisions/0132-loan-kinds-rates.md)). Each row's escrow is the latest `set_loan_payment` change on or before its date, else the loan's own `escrow_minor`, and its payment is its principal and interest plus that escrow; the balloon moves with the last row's escrow ([0281](../decisions/0281-loan-escrow-from-a-date.md)).

A `demand` loan has nothing scheduled ahead. `rows` are the payments attached on or before `as_of`, oldest first (lines still on the books and not waiting for review, pending lines included), each with the balance after it, and `data.accrued` is `{ "as_of", "since", "days", "carried", "carried_minor", "interest", "interest_minor", "balance", "balance_minor" }`. `interest` is the interest due on `as_of` (`YYYY-MM-DD`, default today in UTC): `carried`, the interest accrued before the last payment that the payments did not pay, plus what accrued from the last payment (or the start) to `as_of`, daily on actual/365 at the rate in force on each day. Each period between payments is summed exactly and rounded half to even once; interest is simple (carried interest earns none). A malformed `as_of` is `validation` on any loan; the other kinds do not use it.

### get_loans_paid

Input `{ "period": "all", "year": 2026 }` (both optional). `period` is `all` (default: since each loan started) or `year` (one calendar year; `year` defaults to this year in UTC, and is `validation` with `period` `all`). Output `data`: `{ "period", "year", "loans", "totals" }` (FLOW-142). `year` is null for `all`. Each of `loans[]` has `loan_id`, `name`, `currency`, `status`, `closed_on`, `kind`, `principal_minor`, `balance_minor`, `payments` (the attached payments in the period), `splits_saved` (false when no payment is attached, so only the principal is known) and `paid` `{ "principal_minor", "interest_minor", "escrow_minor", "fees_minor", "total_minor" }`. Since the start, the principal is `principal_minor` less `balance_minor` (never below zero), the balance `list_loans` shows; in a year it is the principal parts of that year's payments. Interest, escrow and fees are the saved splits of the attached payments (`mcp_loan_payments`, posted lines only per [0184](../decisions/0184-pending-bank-lines-hidden.md)), parts waiting for review included, as the app's loans summary and loan page show them. `totals[]` sums the open loans per `currency`: `open_loans`, `start_debt_minor` (`all`: the loans' principal; `year`: today's balance plus the year's principal), `balance_minor` and `paid`. A loan that is not open is listed in `loans` but left out of `totals`. Read only.

### add_loan

```json
{
  "idempotency_key": "loan-1",
  "name": "Example Bank",
  "principal": "120000.00",
  "annual_rate_percent": 6.875,
  "term_months": 360,
  "start_date": "2026-01-01",
  "escrow": "100.00",
  "currency": "USD"
}
```

Optional `kind` (default `amortizing`; [0132](../decisions/0132-loan-kinds-rates.md)):

- `interest_only` needs `interest_only_months` (1 to `term_months`). Those months pay interest and escrow only; the default `payment` is then the annuity over the months left (over one month when they equal the term, so the principal is due in the last month).
- `balloon` needs `amortization_months` (`term_months` to 600). The default `payment` is the annuity over those months, and the rest of the balance is due at the term.
- `demand` takes no `term_months`, `payment` or `escrow` (each is `validation`). Interest accrues daily between payments (see `attach_loan_payment`); a 0% rate is allowed. The output's `payment` is null and `schedule_preview` is `[]`.

A kind field without its kind (`interest_only_months` on another kind, for example), or a missing `term_months` on a kind that is not `demand`, is `validation`, and the message names the field (`interest_only_months: only with kind interest_only`, `term_months: required unless kind is demand`). Months are whole numbers, not text: `"12"` is `term_months: expected number, received string`. Optional `payment` and `escrow` (default 0). Optional `project_id` files the loan under a project of this company; a project of another company, or an unknown one, is `refused` / `project not found` and nothing is written. Omitted `currency` uses `mcp_company_loan_currency()` (USD only when every one of the newest 1000 open lines is USD, the same lines the app reads; otherwise ILS). Output includes computed `payment`, `schedule_preview` (first three rows), `id`, and `undo_kind`: `"loan"`. Invalid terms return `validation` with a `LoanScheduleError` code (`principal`, `rate`, `term`, `payment`, `escrow`, `start_date`, `payment_below_interest`, `kind`, `interest_only_months`, `amortization_months`, `rate_date`). The database holds the kind fields too (`loans_kind_chk`), so terms that slip past are `refused` / `invalid loan terms`.

### update_loan

Patch fields: `name`, `principal`, `annual_rate_percent`, `term_months`, `start_date`, `payment`, `escrow`. `currency` is rejected. An explicit `null` (other than `project_id`) or an empty patch is `validation`; as in `add_loan` and `attach_loan_payment`, the message names the field and what it takes, such as `escrow: expected a number or text` or `arguments: nothing to change` (FLOW-414). The name is trimmed. A patch that leaves principal-and-interest (`payment` minus `escrow`) below the first month's interest is `refused` / `payment below interest`, and nothing is stored. The same rule holds for a loan saved in the app. A `principal` below the principal already paid (the posted principal parts that count in `list_loans`' balance) is `refused` / `loan balance exceeded`; equal to it saves, with a balance of zero. An undo that would lower the principal that far is refused the same way ([0121](../decisions/0121-loan-balance-checks.md)). `project_id` files the loan under a project, `null` clears it, and leaving it out keeps it; a project of another company is `refused` / `project not found`. Payments already attached stay on the project they were filed under. `status` (`open`, `paid_off`, `closed`) and `closed_on` (`YYYY-MM-DD`, or `null`) mark a loan as ended ([0122](../decisions/0122-loan-status.md)): a loan that is not open needs `closed_on` (`refused` / `closed_on required`), an open one cannot have it (`refused` / `loan is open`), and `status: "open"` alone reopens the loan and clears the date and the refinance link (`refinanced_into_id`, FLOW-962); undo puts the link back while the loan it named still exists and no link was set since. Closing on a day before a payment that is already attached is `refused` / `payments after closed_on`. Output `{ "id", "project_id", "status", "closed_on", "balance_left", "undo_kind": "loan_update" }`; `balance_left` is the principal Flow never saw paid, set only when the loan is not open. Undo restores the previous project (or none), status and `closed_on`, and is `refused` / `project not found` if that project was deleted since. An edit kept before these fields existed undoes without touching the status. `interest_category_id`, `escrow_category_id` and `principal_category_id` (a category id, or `null` for the default) file that part of payments attached later ([0128](../decisions/0128-loan-part-categories.md), [0166](../decisions/0166-loan-interest-kept-out.md)): interest and escrow take any expense category, counted in the P&L or kept out (a kept-out one keeps that part out of profit, such as a rehab or flip loan's interest carried as a cost), principal needs an expense category kept out, and a built-in loan category takes only its own part; otherwise `refused` / `category does not fit the loan part`. Another company's or an unknown category is `refused` / `category not found`. Payments already attached keep their categories (`set_loan_part_category` moves one payment's part, and `set_loan_category_from` switches a part from a date on; [0227](../decisions/0227-loan-part-category-override.md)). Undo restores them, and is `refused` / `category not found` if one of them was deleted since, or `category does not fit the loan part` if it no longer fits (a principal category now counted in the P&L). `fees_category_id` (a category id, or `null`) files the fees part of payments attached later when the attach names none ([0130](../decisions/0130-loan-fees-installments.md)): any expense category, counted in the P&L or kept out, that is not a built-in loan category, or the built-in interest one (`ריבית משכנתא`); otherwise `refused` / `category does not fit the loan part`. `null` clears it; there is no default, so a later attach with fees must then name its own. Output and undo carry it like the other three.

`kind`, `interest_only_months` and `amortization_months` change the loan's kind ([0132](../decisions/0132-loan-kinds-rates.md)). `kind: "interest_only"` needs `interest_only_months` and `kind: "balloon"` needs `amortization_months` in the same patch; a change of kind clears the other kind's field. `kind: "demand"` cannot come with `term_months`, `payment` or `escrow` and clears all three (escrow to 0). A loan leaving `demand` needs `term_months` and `payment` in the patch, or it is `refused` / `invalid loan terms`. `interest_only_months` or `amortization_months` alone changes that field on a loan already of that kind; on another kind it is `refused` / `invalid loan terms`. The payment rule above holds for every kind but `demand`. Output carries `kind`, `interest_only_months` and `amortization_months`, and undo restores them (with the term and payment). Payments already attached keep their parts.

### set_loan_rate

```json
{
  "idempotency_key": "rate-1",
  "loan_id": "<loan id>",
  "effective_date": "2027-01-01",
  "annual_rate_percent": 7.5
}
```

From `effective_date` on, the loan's rate is `annual_rate_percent` (0 to 100, at most 4 decimals), entered by hand when an index such as prime changes; Flow fetches no index ([0132](../decisions/0132-loan-kinds-rates.md)). A second call for the same date changes that row, and `annual_rate_percent: null` removes it (`refused` / `rate not found` when there is none). A date before the loan's `start_date` is `refused` / `rate before the loan start`; an unknown loan or another company's is `refused` / `loan not found`. The rate in force on a date is the latest row on or before it, else the loan's own `annual_rate_percent`; `get_loan_schedule` and `attach_loan_payment` use it, and a change recasts the payment from the first row it applies to. Payments already attached keep their parts. Output `data`: `{ "id", "loan_id", "effective_date", "annual_rate_ppm", "previous_rate_ppm", "undo_kind": "loan_rate" }`; `id` is the rate row's id (kept when the row is removed, so undo can put it back) and `previous_rate_ppm` is the row's rate before the call (null when there was none). Undo `kind: "loan_rate"` takes that id and puts the row back as it was (removed, restored with the same id, or its old rate); if the row changed since, it is `conflict`.

### set_loan_payment

```json
{
  "idempotency_key": "escrow-1",
  "loan_id": "<loan id>",
  "effective_date": "2027-01-01",
  "escrow": "450.00",
  "note": "Escrow analysis letter"
}
```

From `effective_date` on, the loan's escrow, and so its monthly payment, changes, for example after the servicer's escrow analysis (FLOW-1435, [0281](../decisions/0281-loan-escrow-from-a-date.md)). Schedule rows due on or after the date take the new escrow; rows before it keep theirs. `update_loan`'s `escrow_minor` and `payment_minor` change every row instead. Principal and interest do not move with it: they stay driven by the principal, the rate and `set_loan_rate`, so a row's payment is its principal and interest plus the escrow in force on its due date. Give `escrow` (major units, zero or more), or `payment` (the new total: the escrow is the payment less the principal and interest of the first schedule row on or after the date), or both, which must agree with that row (else `validation` naming it). A payment stands on the principal and interest read for that row: when a rate or terms write rebuilt the schedule in between, the write is `conflict` and nothing changes (read again and retry; [FLOW-876](../backlog/tasks/FLOW-876.md)). A second call for the same date changes that change; `escrow: null` with no `payment` removes it (`refused` / `payment change not found` when there is none). `note` (up to 200 characters) is kept with it. A date before the loan's `start_date` is `refused` / `payment change before the loan start`, a demand loan `refused` / `a demand loan has no escrow`, and an unknown loan or another company's `refused` / `loan not found`. Payments already attached keep their parts. `get_loan_schedule`, `attach_loan_payment` (the escrow due on the line's date) and `list_loans` (`escrow_changes`) use it; the forecasts and the Loans list build what is left from the balance with the escrow in force on the next due date, so a change dated after that counts once its date is the next. Output `data`: `{ "id", "change_id", "previous_escrow_minor", "payment_minor", "principal_interest_minor", "undo_kind": "loan_payment" }`: `id` is the write's. FLOW-1452: the loan and date are the ones sent; `escrow_minor` is there when it was not sent as `escrow` (worked out from `payment`), had more than two decimals (rounded), or was written with spaces between its thousands, and `note` only when what is kept differs from what was sent (trimmed, a blank note null). Without them the escrow is kept as sent (none when removed) and so is the note (none when not sent). `previous_escrow_minor` is the escrow of the change on that date before (null when there was none), and `payment_minor` and `principal_interest_minor` the first row on or after the date (null when none is due then, or the change was removed). Undo `kind: "loan_payment"` with that `id` puts the change back as it was; once it changed since, or while a later `set_loan_payment` write on the same loan and date is not undone (undo that one first), it is `conflict`. A loan takes at most 120 changes (`refused` / `too many payment changes`).

### set_loan_index

```json
{
  "idempotency_key": "index-1",
  "loan_id": "<loan id>",
  "rate_index": "il_prime",
  "margin_percent": 0.75
}
```

Links the loan's rate to an index: `il_prime` (the Bank of Israel prime rate) plus `margin_percent` (-100 to 100, at most 4 decimals; negative for prime minus). `rate_index: null` with `margin_percent: null` unlinks it; one without the other is `validation`. Linking writes no rate by itself: `set_index_rate` does, from a date. An unknown loan or another company's is `refused` / `loan not found`. Output `data`: `{ "loan_id", "rate_index", "rate_margin_ppm", "previous": { "rate_index", "rate_margin_ppm" }, "undo_kind": "loan_index" }`. Undo `kind: "loan_index"` with the loan id puts the link before back; once the link changed again it is `conflict` ([0160](../decisions/0160-loan-index-rates.md)).

### set_loan_refinance

```json
{
  "idempotency_key": "refi-1",
  "loan_id": "<loan id>",
  "new_loan_id": "<the new loan's id>"
}
```

Names the loan that replaced this one in a refinance (FLOW-962). `new_loan_id` is another loan of the company (`list_loans` `loans[].id`); `null` clears the link. It does not close the loan: `update_loan` with `status: "closed"` and `closed_on` does, and the app writes both together. An unknown loan, on either side, or another company's is `refused` / `loan not found`; then the loan itself, a loan that is still open (close it first) and a loan that already names this one are `validation`. Deleting the new loan clears the link. Output `data`: `{ "loan_id", "refinanced_into_id", "previous": { "refinanced_into_id" }, "undo_kind": "loan_refinance" }`. Undo `kind: "loan_refinance"` with the loan id puts the link before back; once the link changed again, or the loan it named is gone, it is `conflict` ([0214](../decisions/0214-loan-page-toasts-and-close.md)). `list_loans` shows `refinanced_into_id`. The table itself refuses only the loan naming itself and another company's loan; the open-loan and two-loan-cycle refusals are this tool's, and the app's close sheet writes the link only with a close.

### set_index_rate

```json
{
  "idempotency_key": "prime-2027-01",
  "rate_index": "il_prime",
  "effective_date": "2027-01-01",
  "annual_rate_percent": 5.5
}
```

Records a new index rate from `effective_date` on, for example when the Bank of Israel moves prime. Every loan linked to `rate_index` gets a rate row on that date at `annual_rate_percent` (0 to 100, at most 4 decimals) plus its margin, kept between 0% and 100%: the same row `set_loan_rate` writes, so a row already on that date is replaced, and `get_loan_schedule`, demand interest and `list_loans` use it the same way. A loan whose `start_date` is after the date is skipped and listed in `skipped` with `reason` `rate before the loan start`, and a loan paid off or closed before the date with `rate after the loan closed`. No linked loan is `refused` / `no loan linked to this index`; when every linked loan is skipped it is `refused` / `no linked loan is open on this date`. Output `data`: `{ "id", "rate_index", "effective_date", "index_rate_ppm", "loans": [{ "loan_id", "name", "rate_id", "annual_rate_ppm", "previous_rate_ppm" }], "skipped": [{ "loan_id", "name", "reason" }], "undo_kind": "index_rate" }`; `id` is the write's id. Undo `kind: "index_rate"` with that id puts every row back as it was (removed, or its old rate), all or nothing: if any of those rows changed since, it is `conflict` and nothing moves ([0160](../decisions/0160-loan-index-rates.md)).

### attach_loan_payment

```json
{
  "idempotency_key": "split-1",
  "transaction_id": "<ledger id>",
  "loan_id": "<loan id>"
}
```

Optional inputs ([0130](../decisions/0130-loan-fees-installments.md)):

- `installments` (integer, 1 to 12): the payment covers that many schedule rows, starting at the first row not yet paid: the first row whose scheduled interest plus principal through it is more than the interest plus principal already attached to the loan (lines still on the books and not waiting for review, pending lines included; this line itself left out). Escrow and fees are not counted. So an interest-only row counts as paid once its interest is, and two attaches before the first line posts do not start on the same row (FLOW-135 N1, [0132](../decisions/0132-loan-kinds-rates.md)). The scheduled interest, escrow and principal are the sums of those rows, and the line splits against them as usual. Rows that run past the schedule are `refused` / `not enough schedule rows`. Without it, the row for the line's `doc_date` is used.
- `fees` (an amount above zero, in the format of the other amounts, at most two decimals or `validation`): taken off the line first; the rest splits as usual and a fourth part `fees` is written. A line smaller than the fees is `refused` / `fees exceed the line`. It can go with `installments`.
- `parts` (`{ "interest", "escrow", "principal", "fees"? }`, amounts of zero or more with at most two decimals (more is `validation`, not rounded), `fees` above zero when given): the exact split, used as given. The parts must add up to the line exactly, or it is `refused` / `parts don't add up`. `parts` cannot be combined with `installments` or `fees` (`validation`). The scheduled figures are still taken from the row for the date, for comparison, and scheduled fees equal the fees; on a date with no schedule row they are 0 and the parts are still accepted (FLOW-135 N3).
- `fees_category_id` (a category id): this payment's fees category. Allowed only when the payment has fees (`fees` or `parts.fees`); otherwise `validation`. It is sent to the database as `category_id` on the fees part, so a replay with the same key matches.
- `interest_category_id`, `escrow_category_id`, `principal_category_id` (category ids, [0227](../decisions/0227-loan-part-category-override.md)): this payment's category for that part, checked as `update_loan` checks the loan's (interest and escrow: any expense category, in or out of the P&L; principal: an expense category kept out; a built-in loan category takes only its own part), else `refused` / `category does not fit the loan part` or `category not found`. Each is sent as `category_id` on its part.

A part the call names no category for takes, in this order: the loan's switch for that part in force on the line's `doc_date` (`set_loan_category_from`), the loan's own category for the part, and the built-in default (none for fees). The app's split follows the same order.

A catch-up payment of $4,000.00, for example (invented figures), is:

```json
{
  "idempotency_key": "split-2",
  "transaction_id": "<ledger id>",
  "loan_id": "<loan id>",
  "parts": { "interest": "0", "escrow": "1200.00", "principal": "1300.00", "fees": "1500.00" },
  "fees_category_id": "<closing-costs category id>"
}
```

Fees have no default category (the owner's decision, 2026-10-08). The fees part goes to the call's `fees_category_id`, else to the loan's (set with `update_loan`); with neither it is `refused` / `fees category required`, checked by the tool before the write and again by the database. A fees category is any expense category, counted in the P&L or kept out, either one with no loan key or the built-in interest one; one that is not is `refused` / `category does not fit the loan part`, and another company's or an unknown one `refused` / `category not found`. Each fees part counts in the P&L or stays out by its category's flag (a kept-out closing-costs category leaves the P&L unchanged), and a fees category may flip sides of the P&L freely. A replay with the same idempotency key rebuilds the same parts: when the line is already split on this loan, the handler reads it (`get_loan_split`) and adds its principal back to the balance, and leaves the line's own parts out of what is already paid, so `installments` start on the same row.

A `demand` loan has no schedule ([0132](../decisions/0132-loan-kinds-rates.md)). Interest is the balance left after the payments already attached times the rate in force on each day (`set_loan_rate`), for the days from the last attached payment (or the start) to the line's `doc_date`, on actual/365, summed exactly and rounded half to even once, plus the interest earlier payments left unpaid (carried forward, simple interest: it earns none). The rest of the line is principal, and a line smaller than the interest pays interest only; what it leaves unpaid is carried to the next payment, which pays it as interest first. Escrow is 0. `fees` and `parts` work as on any loan. Payments counted are those on lines still on the books and not waiting for review, pending lines included. `installments` is `refused` / `a demand loan has no schedule rows`; a line dated before the loan's start is `refused` / `payment before the loan start`; a line dated before a payment already attached is `refused` / `a later payment is already attached` (attach in date order, or undo the later one first). The database repeats both checks under the loan lock, so an attach made in the app at the same moment waits and is checked after it. A line already split on this loan skips that check, so a replay with the same `idempotency_key` returns the stored response (another key is `loan already attached`). Principal above the loan balance is still `loan balance exceeded`, and a closed loan still `loan closed`. `parts[]` in the output lists the fees part too.

The handler loads the line, picks the schedule row for `doc_date`, and splits like the app. The database takes exactly one `interest`, `escrow` and `principal` part, plus at most one `fees` part above zero, each a whole non-negative number of minor units, summing to the line; anything else is `refused` / `invalid loan parts`. Principal that would take the loan balance below zero is `loan balance exceeded`, from the app too. A paid-off or closed loan takes only lines dated on or before its `closed_on`; a later one is `refused` / `loan closed`, from the app too ([0122](../decisions/0122-loan-status.md)). A payment whose bank line was still pending, or was removed, counts once the line posts or comes back; if it would then take the balance below zero, its parts are flagged for review instead (`flagged_parts` and `flagged_transaction_ids` in `list_loans`) and stop counting until the split is corrected ([0121](../decisions/0121-loan-balance-checks.md)). A loan saved before these checks with a payment below the interest makes this tool and `get_loan_schedule` return `refused` / `payment below interest` until the payment is raised. Output includes `parts[]` and `undo_kind`: `"loan_split"`. Undo `kind: "loan_split"` takes the **transaction** id. Once attached, the payment counts by its parts in `get_totals`, `get_project` and `list_project_category`: interest and escrow stay in the P&L under `ריבית משכנתא` and `מסים וביטוח`, and the principal counts under `תשלומי הלוואה`, which is kept out and shows in the excluded totals; a loan that names its own category for a part uses that one instead ([0128](../decisions/0128-loan-part-categories.md); each part counts by its category's flag, so interest in a kept-out category stays out of the P&L ([0166](../decisions/0166-loan-interest-kept-out.md))). The line's own category gets nothing. A split that needs review, or a line that carries VAT, counts whole instead ([0100](../decisions/0100-loan-split-pnl.md)). Deleting the split (undo) removes every part, a fees part too, and puts the whole line back. If the parts were corrected in the app after the attach (a changed amount or category; `scheduled_minor` is not compared), undo is `conflict` and the corrected split stays. An undo of `update_loan` that would bring back a payment below the interest is `refused` / `payment below interest`.

When the loan has a project and the line has no project, no shares and no role (and a category), the line is filed as a direct cost on that project, the same rule `assign_expense` uses, so the parts count there: interest and escrow as direct cost, principal in the excluded totals (FLOW-105, [0105](../decisions/0105-loan-project.md)). Output `project_inherited` (true or false), `project_id` (when inherited) and `project_inherited_reason` when false: `loan has no project`, `line already has a project`, `line has shares`, `line has a role`, `line has no category`, `line category is a guess` (a suggested category is not confirmed by the attach; confirm it with `assign_expense`, which also files the line) or `project not set` (filing the line failed; the parts are still attached). The line is then left exactly as it was. Undo of `loan_split` restores the line's previous project when nothing changed it since, including its role, which is none for a line under an income (reversal) category (`project_restored` true); a line changed after the attach keeps its new project (`project_restored` false).

### detach_loan_payment

```json
{ "idempotency_key": "unmatch-1", "transaction_id": "<ledger id>" }
```

Takes one line off the loan it was attached to, by `attach_loan_payment` or in the app ([FLOW-114](../backlog/TASKS.md#flow-114), [0136](../decisions/0136-loan-unmatch.md)). Its interest, escrow, principal and fees parts are removed: the line counts whole under its own category again, and the loan balance no longer counts its principal. The line keeps its project and category (undo of `loan_split` gives back a project the attach filed, but only before the detach or after the detach is undone; on a detached line it is `conflict`). A line with no loan split is `refused` / `line has no loan split`; an unknown line or another company's is `refused` / `transaction not found`. A detached line can be attached again with `attach_loan_payment` (exact `parts` and a category per part, for example); the new attach is the one `undo` `kind: "loan_split"` then takes back (FLOW-151: before it, a re-attach was `The write was refused.`). Write rate limit and idempotency key as for every write.

Output `data`: `{ "transaction_id", "loan_id", "parts": [{ "part", "amount_minor" }], "undo_kind": "loan_detach", "id" }`, parts in the order interest, escrow, principal, fees, in minor units. Undo `kind: "loan_detach"` with the transaction id puts the same parts back (amounts, categories, review flags). It is `conflict` when the line was matched again since, when the parts no longer fit (the line's amount changed, the balance no longer takes the principal, a part's category no longer fits), or when the loan is a demand loan and a later payment of it was matched since (payments go in date order, [0132](../decisions/0132-loan-kinds-rates.md)), and `not_found` when the line or the loan was removed.

### set_loan_part_category

```json
{ "idempotency_key": "parts-1", "transaction_ids": ["<ledger id>"], "part": "interest", "category_id": "<category id>" }
```

Sets the category of one part (`interest`, `escrow`, `principal` or `fees`) of attached loan payments, which stay attached ([FLOW-148](../backlog/TASKS.md#flow-148), [0227](../decisions/0227-loan-part-category-override.md)). The loan balance, the payments `get_loan_schedule` and `list_loans` count, and the paid interest do not change; only where the part counts does. Interest moved from a kept-out holding-costs category into `ריבית משכנתא`, for example, counts in the P&L from then on. `transaction_ids` is 1 to 100 lines, each once (a line twice is `validation`). `category_id` is checked as on `attach_loan_payment` (`category does not fit the loan part`, `category not found`); `null` puts the part back on the category the payment would take now: the loan's switch in force on its date, else the loan's category, else the default (with none, a fees part is `refused` / `fees category required`). All or nothing: a line that is unknown or another company's (`transaction not found`), has no loan split (`line has no loan split`) or has no such part (`payment has no such part`, a payment with no fees part) refuses the whole call and nothing is written.

Output `data`: `{ "id", "part", "category_id", "lines": [{ "transaction_id", "loan_id", "previous_category_id", "category_id" }], "undo_kind": "loan_part_category" }`. Undo `kind: "loan_part_category"` takes that `id` (the write) and puts every part back, all or nothing: `conflict` when any of them changed since (moved again, or the split saved again in the app), or when a category it had was deleted or no longer fits. An undo of the `attach_loan_payment` that wrote the parts is `conflict` after this call, since a part's category changed; undo this call first.

### set_loan_category_from

```json
{ "idempotency_key": "switch-1", "loan_id": "<loan id>", "part": "interest", "effective_date": "2026-03-10", "category_id": "<category id>", "apply_to_existing": false }
```

From `effective_date` on, one part of the loan's payments goes to `category_id` ([0227](../decisions/0227-loan-part-category-override.md)): a dated switch on the loan, like `set_loan_rate`. A rehab loan's interest, for example, is a kept-out holding cost until the rehab ends and `ריבית משכנתא` after it. A payment attached later takes the latest switch on or before its own `doc_date`, else the loan's category, else the default; a category the attach names still wins. So a payment dated before the switch keeps the loan's category even when it is attached after it. `category_id` fits the part as on `update_loan` (`category does not fit the loan part`, `category not found`). A second call for the same loan, part and date replaces that switch; `category_id: null` removes it (`refused` / `switch not found` when there is none). A date before the loan's `start_date` is `refused` / `switch before the loan start`; another company's or an unknown loan `refused` / `loan not found`.

Payments already attached keep their categories, unless `apply_to_existing` is `true` (default `false`): then every attached payment of that part dated from `effective_date` until the loan's next switch for the part (or all after it, when there is none) is re-filed under the category now in force on its date. That includes a part whose category was set by hand on the attach or with `set_loan_part_category`. A removal with `apply_to_existing` files those payments under what is in force without it.

Output `data`: `{ "id", "loan_id", "part", "effective_date", "category_id", "previous_category_id", "moved": [{ "transaction_id", "doc_date", "previous_category_id", "category_id" }], "undo_kind": "loan_category_from" }`; `moved` is `[]` without `apply_to_existing`. Undo `kind: "loan_category_from"` takes that `id` and puts the switch and every moved part back, all or nothing: `conflict` when the switch or any moved part changed since. `list_loans` shows the switches as `category_switches`. A switch follows the loan rules for its category: a category a principal switch uses cannot be counted in the P&L (`loan category is fixed`), and one any switch uses cannot be deleted (`a loan uses this category`); moving a category's lines moves its switches too, and `delete_loan` and its undo keep them.

### delete_loan

```json
{ "idempotency_key": "delete-loan-1", "loan_id": "<loan id>" }
```

Deletes a loan with its rate rows and the split parts of every payment matched to it ([FLOW-110](../backlog/TASKS.md#flow-110), [0142](../decisions/0142-loan-delete-and-order.md)). Those payments count whole again under their own categories, and the loan's principal no longer counts. An unknown loan or another company's is `refused` / `loan not found`. Output `data`: `{ "loan_id", "name", "payments", "undo_kind": "loan_delete", "id" }`, where `payments` is how many lines were unmatched.

Undo `kind: "loan_delete"` with the loan id puts back the loan, its rates and its parts. It is `conflict` when one of those lines was matched again since, or when the parts no longer fit it. A project or loan category deleted since is left empty on the restored loan. It is `not_found` when the owner already put the loan back in the app.

### reorder_loans

```json
{ "idempotency_key": "order-1", "loan_ids": ["<loan id>", "<loan id>"] }
```

Saves the order of the loans list, first to last. `loan_ids` names every loan of the company once, open and closed. A list that leaves one out, names one twice or names another company's loan is `validation`, so a list read before a loan was added or deleted is refused. Output `data`: `{ "loan_ids", "undo_kind": "loan_order", "id" }`, where `id` is the company id. Undo `kind: "loan_order"` puts back the order before. It is `conflict` when the order changed, or a loan was added or deleted, since.

### undo (loan kinds)

| `kind` | `id` |
| --- | --- |
| `loan` | loan id from `add_loan` |
| `loan_update` | loan id |
| `loan_split` | transaction id |
| `loan_rate` | rate row id from `set_loan_rate` |
| `loan_detach` | transaction id from `detach_loan_payment` |
| `loan_delete` | loan id from `delete_loan` |
| `loan_order` | company id from `reorder_loans` |

Refused messages add `loan not found`, `loan currency mismatch`, `loan already attached`, `loan balance exceeded`, `no schedule row for this date`, `loan categories missing`, `invalid loan terms`, `project not found`, `payment below interest`, `invalid loan parts`, `rate before the loan start`, `rate not found`, `a demand loan has no schedule rows`, `payment before the loan start`, and `a later payment is already attached`.

## Line splits · FLOW-311

### split_line

Splits one bank line into parts, each with its own category, optional project, and an exact amount in minor units of the line's currency (cents for USD, agorot for ILS), a percent of the line, or the rest. Decisions [0104](../decisions/0104-line-split-by-category.md) and [0123](../decisions/0123-line-split-percent-rest-reversal.md).

```json
{
  "idempotency_key": "wire-1",
  "transaction_id": "22222222-2222-4000-8000-000000000020",
  "parts": [
    { "category_id": "c0ffee00-1111-4000-8000-0000000000a1", "project_id": "8c1a0b2e-1111-4000-8000-000000000001", "amount_minor": 25000 },
    { "category_id": "c0ffee00-1111-4000-8000-0000000000a1", "project_id": "8c1a0b2e-1111-4000-8000-000000000002", "amount_minor": 292000 }
  ]
}
```

A refund of $100 filed as North rent, with 30% going back against South's repairs, $20 against North's insurance, and the rest staying on the line:

```json
{
  "idempotency_key": "refund-1",
  "transaction_id": "22222222-2222-4000-8000-000000000021",
  "parts": [
    { "category_id": "c0ffee00-1111-4000-8000-0000000000a1", "project_id": "8c1a0b2e-1111-4000-8000-000000000002", "percent": 30 },
    { "category_id": "c0ffee00-1111-4000-8000-0000000000a2", "project_id": "8c1a0b2e-1111-4000-8000-000000000001", "amount_minor": 2000 },
    { "rest": true }
  ]
}
```

- Two to 50 parts. Each gives exactly one of `amount_minor` (a whole number above zero), `percent` (above 0, up to 100, at most 4 decimals, of the whole line) or `rest: true`.
- Percent parts are rounded together so they hit the line to the cent: each takes the floor of its share and the missing cents go to the largest remainders, the first part first on a tie. 50/50 of $100.01 is $50.01 and $50.00.
- At most one part is the rest: it takes what the other parts leave. Without `category_id` it keeps the line's own category; without `project_id` the line's project. A rest with nothing left is dropped.
- Without a rest part the parts must sum exactly to the line's net amount, or the write is `refused` with `parts must sum to the line`.
- A part whose category is the other kind (an expense category on an inflow, such as a supplier refund; an income category on an outflow) is a reversal: it lowers that side of the P&L, like a whole reversal line, and needs its own `project_id` unless it is the line's own category or a kept-out category (it counts in no P&L, [0138](../decisions/0138-line-split-review-followups.md)); a line the owner put in the P&L (`set_line_pnl` true) counts its kept-out parts too, so there a kept-out reversal part needs a project, and `set_line_pnl` true on a line with such a part is `refused` with `a reversal part needs a project`. Parts may repeat a category and project ([FLOW-1360](../backlog/TASKS.md#flow-1360)): rent and a late fee on one property, two months' rent, a voucher payment and the tenant's portion. Each part is its own entry, and the P&L per category and project is the sum of its parts, as if they were one.
- `project_id` is optional. A part without it keeps the line's project and P&L role; on a shared line it is shared by the line's allocations in proportion. A part with a project counts as that project's direct cost (or overhead, for the overhead project).
- `gross_up: true` marks a gross-up part — an opposite-sign item that nets against the line, **not** a reversal: gross loan proceeds (+income) minus a closing cost on a deposit, or a positive credit on a payment ([0206](../decisions/0206-gross-up-split-parts.md)). It may use **either** category kind, and the effect is derived from the category kind vs the line and reported by `get_expense` ([0207](../decisions/0207-gross-up-contra-effect.md)): a category of the **opposite** kind to the line (an expense category on a deposit, an income category on a payment) is a **normal** real item of its kind (a gross-up expense raises the expense total, a gross-up income raises income); a category of the **same** kind as the line is a **contra** entry that reduces its own category (an expense category on a payment credits it, so the category can end as a negative expense; an income category on a deposit lowers it), netting it. `category_kind_mismatch` no longer fires for a gross-up part. You may pass `effect` (`"contra"` or `"normal"`) for explicitness; it must match the derived value (else `validation`) and is optional — when omitted the server derives it. A gross-up part must name `project_id`; in v1 it is an exact `amount_minor` only (`gross_up` with `percent` or `rest` is `validation`), VAT-free. The sum rule is signed: a gross-up part's amount is subtracted either way, so the parts' signed total equals the line; only the P&L placement/sign changes. Each part the output returns carries `gross_up`.
- `memo` (optional, [FLOW-1360](../backlog/TASKS.md#flow-1360)) is the part's own note: a string of 1 to 200 characters once trimmed, or `null` for none (`validation` otherwise). It is returned on each part by `split_line`, by `get_expense` in `line_split.parts` (`memo`, null when none), and kept by `undo` and by `move_category_lines`. A part without one returns no `memo` key in `split_line`'s output, as before.
- `parts: []` clears the split, and the line counts whole again.
- Refused: `transaction not found`, `category not found`, `project not found`, `a reversal part needs a project`, `a gross-up part needs a project`, `line amount is zero`, `parts must sum to the line`, `parts exceed the line`, `a part rounds to zero`, `nothing is left for the rest` (one part would remain), `line has no category for the rest`, `line has a loan split` (use one or the other), and `line has an open review` (resolve the review with `assign_expense` first). A `split_mismatch` review does not block the call.
- When the bank sync changes the amount of a split line so the parts no longer sum to it, the line counts whole and gets an open review item with `reason` `split_mismatch` in `list_review` (unless it already has an open review). Send new parts that sum to the new amount, or `parts: []`, and the review closes; it also closes by itself if the amount comes back to match. Approving or skipping it in the review queue keeps the line counting whole. Undo of a fix brings back the old parts and the review. [FLOW-312](../backlog/TASKS.md#flow-312), [0125](../decisions/0125-split-line-resync-review.md).
- VAT stays on the line. The parts split the net amount.
- While a split is in place, `set_expense_category` and `assign_expense` change only the line's own category and project, which the P&L does not read for a split line. Clear the split with `parts: []` first, or send new parts.

Output `data`: `{ "transaction_id", "parts": [{ "category_id", "project_id", "amount_minor", "gross_up" }], "undo_kind": "line_split", "id", "write_id" }`, with every part in minor units as stored (percents and the rest resolved), `gross_up` true on a gross-up part. `write_id` names this write for `undo_batch`; `undo` does not take it. Undo `kind: "line_split"` with the transaction id puts back the parts from before this write (none, or an earlier split), with their percent and rest markers, and the line's assignment flags. If the parts changed since, undo is `conflict`. It is also `conflict` when the line is now in the P&L (`set_line_pnl` true) and the parts it would put back include a reversal part with no project ([0138](../decisions/0138-line-split-review-followups.md)); undo the `line_pnl` write first.

Once split, the line counts by part in `get_totals`, `list_projects`, `get_project` and `list_project_category`: each part under its own category and project, a part in a kept-out category in the `excluded_*` totals, and the line's own category gets nothing. `count` still counts the line once. If a bank re-sync changes the line amount so the parts no longer sum, the line counts whole until it is split again; `get_expense` shows `line_split.parts_match: false`.

`get_expense` on a split line adds `line_split`: `{ "currency", "line_minor", "parts": [{ "category_id", "category_name", "project_id", "project_name", "amount_minor", "percent", "rest", "gross_up", "effect" }], "parts_match" }`. `percent` is the percent the part was given (null for an amount or the rest) and `rest` marks the part that took what was left; both are informational, `amount_minor` is what counts, and a part put back by undo of a write made before FLOW-133 shows neither. `gross_up` is true on a gross-up part (a real item that nets against the line, [0206](../decisions/0206-gross-up-split-parts.md)); a gross-up part also carries `effect` (`"contra"` or `"normal"`), derived from its category kind vs the line ([0207](../decisions/0207-gross-up-contra-effect.md)); `parts_match` is the signed sum (a gross-up part subtracted) equal to the line. A part names `project_id`, `project_name`, `percent`, `rest`, `gross_up`, `effect` and `memo` only when it has them (`rest` and `gross_up` are true when present; a missing key is null or false), and the answer keeps `transaction_id` for the app build live during a deploy (FLOW-1368; the MCP answer strips it, as before).

### set_line_pnl

Takes one line out of the P&L, or counts one line of a kept-out category. Decision [0112](../decisions/0112-line-out-of-pnl.md).

```json
{ "idempotency_key": "out-1", "transaction_id": "22222222-2222-4000-8000-000000000020", "in_pnl": false }
```

- `in_pnl: false` keeps the line out, `true` counts it although its category is kept out, `null` clears the override so the line follows its category again. The override wins over the category's `excluded_from_pnl` and covers every part of a split line.
- An out line moves to the `excluded_*` totals of `get_totals`, `list_projects` and `get_project`, and to `get_breakdown`'s `excluded` group, on both bases. Nothing is hidden, except that an unpaid supplier invoice is in no field on `cash` ([0118](../decisions/0118-unpaid-invoices-cash-basis.md)).
- Refused: `transaction not found` (also another company's line) and `loan line is fixed` (a line with a loan split or in a loan category; its parts decide what counts).

Output `data`: `{ "transaction_id", "in_pnl_override", "in_pnl", "undo_kind": "line_pnl", "id", "write_id" }` (`write_id` is for `undo_batch`). Undo `kind: "line_pnl"` with the transaction id puts back the override from before this write. If the override changed since (for example in the app), undo is `conflict`.

### set_lines_pnl

`set_line_pnl` for up to 200 lines in one write. Each item is `{ "transaction_id", "in_pnl" }`, and `in_pnl` is required (`null` clears). Duplicate `transaction_id` values are `validation`. A bad row does not block good rows. Rows use the key `idempotency_key:ordinal`, so the key is 1–124 characters.

```json
{
  "idempotency_key": "out-batch-1",
  "items": [
    { "transaction_id": "22222222-2222-4000-8000-000000000020", "in_pnl": false },
    { "transaction_id": "22222222-2222-4000-8000-000000000021", "in_pnl": null }
  ]
}
```

Output `data`: `{ "batch_key", "ok_count", "error_count", "results" }`, each result `{ "transaction_id", "ok": true, "in_pnl", "undo_kind": "line_pnl" }` or `{ "transaction_id", "ok": false, "code" }`. [undo_batch](#undo_batch) with `batch_key` undoes the rows that succeeded.

## Cash view · FLOW-413

The monthly cash view (תזרים): money that moved in and out, separate from the P&L. Decision [0168](../decisions/0168-cash-flow-view.md). Amounts are gross (VAT included), positive minor units per currency, nothing converted. Every line counts once, a line split or a loan payment by its parts, and a loan payment counts whole, principal included. Out by default: both `העברות` categories, internal transfers, credit card bill payments and money received from a loan (`כסף שהתקבל מהלוואות`, a default income category). A category that is only a guess still counts until it is confirmed, as in the P&L.

The company's `cash_basis` picks each line's month: `paid` (the default) is the payment date, and an open invoice or credit note is not cash yet; `invoice` is the document date, open invoices included. Income follows the P&L's document rule on each basis, so an invoice and its receipt never both count.

### get_cash_months

`cash_months(p_months)`. `months` is 1 to 24 (default 6), counting back from the current month.

Input: `{ "months": 3 }`.

Output `data`: `basis` (`paid` or `invoice`), `base_currency`, and `months[]` newest first: `month` (`YYYY-MM-DD`, the first day) and `by_currency[]` (the base currency first and always present): `currency`, `in_minor` (נכנס), `out_minor` (יצא), `net_minor` (in less out), `profit_minor` (the month's net profit on the company's basis, equal to `get_profit_months` without a basis), `excluded_count`, `excluded_in_minor` and `excluded_out_minor` (what the view leaves out). FLOW-418: `not_in_profit_minor` (`net_minor` less `profit_minor`, so "רווח החודש" and "לא נספר ברווח" add up to the month) and `not_in_profit_categories[]` (`name`, `amount_minor` signed like net, largest first): the cash in the view that the P&L leaves out. VAT and lines out of the view but in profit are what the categories do not cover.

With `year` instead of `months` (FLOW-417), `cash_year_months(p_year)` returns that calendar year's months in the same shape: all 12 for a past year, January to this month for this one. A later year, or `year` with `months`, is a validation error.

FLOW-364: `to_day` (1 to 31; not with `year`, otherwise a validation error) adds `previous_to_day`: the month before the current month, up to the same day of it (`cash_month_to_day(p_month, p_day)`; a day past the month's end counts to its last day). It has `month` (`YYYY-MM-DD`, the first day), `day` and `by_currency[]` (`currency`, `in_minor`, `out_minor`; one row per currency with money in or out, in no set order; a missing base currency reads as 0). Input: `{ "to_day": 11 }`.

### get_weekly_summary

`weekly_summary(p_week_start)`. One week, what the weekly summary sheet shows when the Sunday push is tapped (FLOW-517, decision 0211). A week runs Sunday to Saturday, Israel time. `week_start` is its Sunday (`YYYY-MM-DD`); left out, the week that just ended. A non-Sunday or a future week is a validation error.

Input: `{ "week_start": "2026-10-04" }`.

Output `data`: `week_start`, `currency` (the base currency), `lines` (synced lines that came in during the week, by when they arrived), `auto_approved` (of those, how many never needed a review), `week_waiting` (of those, how many still wait), `waiting` (the whole open review queue now, as Home and the push count it), `in_minor` and `out_minor` (the week's money in and out, as `get_cash_months` counts a month), `profit_minor` (the week's net profit on the company's basis, as `get_cash_months`' `profit_minor`), `kept_out_minor` (in less out less profit), `prev_profit_minor` (the week before's profit; null before the books start), `alert` (the active, non-overhead project most over budget by percent, spent as `list_projects` counts it: `project_id`, `name`, `spent_minor`, `budget_minor`; null when none is over) and `more_over_budget` (how many other active projects are over budget). Lines waiting for review count in the sums, as on Home.

### get_cash_years

`cash_years()`. The cash view's whole history (FLOW-417, decision 0174), on the company's cash basis, through the end of this month. No input.

Output `data`: `basis`, `base_currency`, `this_month` and `first_month` (`YYYY-MM-DD`, the first day; `first_month` is null when no line counts in cash yet), `by_currency[]` (the total since `first_month`: `currency`, `in_minor`, `out_minor`, `net_minor`; the base currency first and always present), and `years[]` newest first, from `first_month`'s year to this one, empty years included: `year` and `by_currency[]` in the same shape. A year's months (`get_cash_months` with `year`) add up to its row.

### get_cash_lines

`cash_month_lines(p_month, p_side, p_currency, p_limit, p_offset)`. The lines behind a `get_cash_months` figure. `month` is `YYYY-MM` or a date in it; `side` is `in`, `out`, `excluded` (left out of the view), or `not_in_profit` (in the view, left out of the P&L; FLOW-418); `currency` defaults to the base currency. `month` and `side` are required, and there's one side per call; a missing or unknown one is `validation`, and the message names the field and what it takes ([FLOW-215](../backlog/TASKS.md#flow-215)). A call returns at most 100 rows: `limit` is 1 to 100 (default 40), and while `has_more` is true, call again with `offset` + `limit` for the next page.

Input: `{ "month": "2026-09", "side": "out" }`.

Output `data`: `rows[]` newest first (`transaction_id`, `part`, `description`, `supplier_name`, `project_name`, `category_name`, `doc_date`, `cash_month_date`, `currency`, `amount_minor`, `side`, `shared`, `source`, `kept_out`, `parts`, `line_minor`, `pending`, `in_pnl`, `recurring`) and `has_more`. `pending` is `true` while the row's transaction has an open review; `in_pnl` is `false` when the row is left out of the P&L (on `not_in_profit`, and for a category kept out of profit). `recurring` is `true` when the row's line belongs to a charge `get_recurring_schedule` lists for that month: the same party (or one answered the same), direction, currency and project as that charge's own lines, matched by the line's document date as the schedule matches its arrivals (so on the cash basis a bill dated last month and paid this month reads `false` on this month's row); a split line reads `true` when any of its parts belongs to a charge (FLOW-1035). A loan payment has a row per part; a line split's parts on one side are one row. On a line with a valid split by category, `parts` lists the parts that row counts (`name` is the part's category, `amount_minor` signed like the row's, largest first) and `line_minor` is the whole line's bank amount; both are null on any other row (FLOW-432).

### get_project_cash_months

`project_cash_months(p_project, p_months)` ([0176](../decisions/0176-project-opens-on-cash.md), FLOW-419). One project's cash per month, in `get_cash_months`' shape. `project_id` is required (from `list_projects`); `months` is 1 to 24 (default 4). A line filed or split to the project counts whole (its part); a shared line counts the project's allocation share of its gross, so a project shows its own part of a bill. `profit_minor` is the project's profit for the month on the company's basis (income less direct and shared cost, as `get_profit_months` with `project_id`), before the overhead share. `not_in_profit_minor` and `not_in_profit_categories` are `get_cash_months`' לא נספר ברווח for the project (FLOW-418). A project of another company, or an unknown one, is `not_found`.

Input: `{ "project_id": "…", "months": 4 }`.

### get_project_cash_lines

`project_cash_month_lines(p_project, p_month, p_side, p_currency, p_limit, p_offset)`. The lines behind a `get_project_cash_months` figure, with `get_cash_lines`' arguments and rows plus `project_id`, side `not_in_profit` included. A shared line's `amount_minor` is the project's share, and its row has `shared: true`; `project_name` is null.

Input: `{ "project_id": "…", "month": "2026-09", "side": "out" }`.

### match_lines

`match_lines(p_rows, p_window_days, p_direction, p_currency)`, read only ([FLOW-213](../backlog/tasks/FLOW-213.md)). Reconciles an outside ledger export against Flow in one call. `rows` is 1 to 500 of `{ "date": "YYYY-MM-DD", "amount_minor": <non-zero integer>, "ref": "<optional, up to 200 characters>" }`; the sign of `amount_minor` is ignored. A row matches a line of the same gross amount in `currency` (the base currency by default) whose document date or payment date is within `window_days` (0 to 31, default 5) of the row's date. `direction` (`income` or `expense`) narrows the lines. Removed and void lines never match; pending lines do. Each row gets at most one line and each line at most one row, closest dates first, then row order.

Input: `{ "rows": [{ "date": "2026-09-05", "amount_minor": -12000, "ref": "INV-1" }], "window_days": 3 }`.

Output `data`: `currency`, `window_days`, `direction`, `from` and `to` (the rows' first and last date), `rows[]` (`index`, `date`, `amount_minor`, `ref`, `match` or null, `candidate_count`, and `candidates`: up to 5 lines, closest first), `matched_count`, `unmatched_rows` (row indexes), `unclaimed_count` and `unclaimed_lines` (up to 200 lines dated `from` to `to` that no row took, oldest first). A line is `transaction_id`, `doc_date`, `cash_date`, `amount_minor` (signed gross), `currency`, `direction`, `line_status`, `party`, `description`, `project_name`, `pnl_role` and `category_name`, plus `day_diff` on a match or a candidate.

### set_category_cash

```json
{ "idempotency_key": "cash-cat-1", "category_id": "c0ffee00-1111-4000-8000-0000000000a1", "in_cash": false }
```

Counts a category's lines in the cash view or leaves them out, separate from `set_category_pnl`. A line's own `set_line_cash` wins. Output `data`: `{ "id", "in_cash", "undo_kind": "category_cash" }`. Refused: `category not found`. Undo `kind: "category_cash"` with the category id puts back the flag from before; `conflict` once it was changed again. Refused while it would move a figure in a closed period (`refused` / `the books are closed through YYYY-MM-DD: this setting changes them`, FLOW-1170); move the closed date back with `set_books_closed_through` first. It counts the category's lines, a split or loan part filed to it included, except a line with its own `set_line_cash`.

### set_line_cash

```json
{ "idempotency_key": "cash-line-1", "transaction_id": "22222222-2222-4000-8000-000000000020", "in_cash": false }
```

`in_cash: false` leaves the line out, `true` counts it although its category is out, `null` follows the category again. It covers every part of a split line and works on loan payments too. Output `data`: `{ "transaction_id", "in_cash_override", "cash_state", "undo_kind": "line_cash", "id", "write_id" }`. Refused: `transaction not found` (also another company's line). Undo `kind: "line_cash"` with the transaction id puts back the switch from before this write, newest first; `conflict` once it was changed since.

### set_lines_cash

`set_line_cash` for up to 200 lines in one write, like [set_lines_pnl](#set_lines_pnl). Each item is `{ "transaction_id", "in_cash" }`, `in_cash` required (`null` clears). Duplicate `transaction_id` values are `validation`; the key is 1–124 characters. Output `data`: `{ "batch_key", "ok_count", "error_count", "results" }`, each result `{ "transaction_id", "ok": true, "cash_state", "undo_kind": "line_cash" }` or `{ "transaction_id", "ok": false, "code" }`. [undo_batch](#undo_batch) with `batch_key` undoes the rows that succeeded.

### set_cash_basis

```json
{ "idempotency_key": "cash-basis-1", "basis": "invoice" }
```

Owner only. `basis` is `paid` or `invoice`. It is the company's one date choice ([0170](../decisions/0170-pnl-follows-company-basis.md)): the cash view, and every P&L read and tool called without a `basis` (`paid` as `cash`, `invoice` as `invoiced`), follow it. Output `data`: `{ "basis", "prior_basis", "undo_kind": "cash_basis", "id" }` (`id` is the company id). Undo `kind: "cash_basis"` with that id puts back the prior basis; `conflict` once it was changed again. Refused while it would move a figure in a closed period (`refused` / `the books are closed through YYYY-MM-DD: this setting changes them`, FLOW-1170); move the closed date back with `set_books_closed_through` first. It counts the lines the basis moves: an income invoice, credit or receipt, an invoice or credit with no cash date, and a line paid on another day than its document date.

### set_line_recurring

```json
{ "idempotency_key": "recurring-1", "transaction_id": "22222222-2222-4000-8000-000000000020", "recurring": false }
```

Marks the line's supplier (or customer) recurring (`true`) or not (`false`) in the line's currency, or leaves it to the rule again (`null`) ([FLOW-415](../backlog/TASKS.md#flow-415), [0172](../decisions/0172-recurring-charges.md)). The switch covers the line's charge, that party's lines in that currency for the line's project ([0188](../decisions/0188-recurring-switch-per-charge.md)), and wins over the rule in `get_missing_bills`, `get_recurring_changes` and `get_expected_months`; the same party's charges in other projects are unchanged. A charge marked recurring with no complete month yet takes its usual day and amount from its latest month, this month included. Output `data`: the [get_line_recurring](#get_line_recurring) state plus `"undo_kind": "line_recurring"`, `id` and `write_id`. Refused: `transaction not found` (also another company's line), `no supplier or customer`. Undo `kind: "line_recurring"` with the transaction id puts back the switch of the same charge from before, even if the line was filed to another project since; `conflict` once it was changed since. Keeping one payment out of the cash view is [set_line_cash](#set_line_cash). The pace is kept when the switch is cleared. Optional `project_id` names another project's charge the line feeds (a split line's part for that project), the only way to reach a charge with no line of its own ([0189](../decisions/0189-recurring-split-parts-usual-amount.md)); a project the line does not feed is refused (`validation`), and the undo keeps that charge.

### set_line_pace

```json
{ "idempotency_key": "pace-1", "transaction_id": "22222222-2222-4000-8000-000000000020", "pace": "quarter" }
```

Sets how often the line's charge recurs (its supplier or customer in the line's currency, for the line's project, [0188](../decisions/0188-recurring-switch-per-charge.md)): `month`, `2months`, `quarter` or `year`; `null` goes back to the detected pace ([0175](../decisions/0175-recurring-pace-dismissals.md)). Late bills and expected months follow it. It does not make a party recurring; `set_line_recurring` does, and clearing that switch keeps the pace. Output `data`: the [get_line_recurring](#get_line_recurring) state plus `"undo_kind": "line_pace"`, `id` and `write_id`. Refused: `transaction not found`, `no supplier or customer`. Undo `kind: "line_pace"` with the transaction id puts back the pace from before; `conflict` once it was changed since. Optional `project_id` names another project's charge the line feeds (a split line's part for that project), the only way to reach a charge with no line of its own ([0189](../decisions/0189-recurring-split-parts-usual-amount.md)); a project the line does not feed is refused (`validation`), and the undo keeps that charge.

### set_line_usual_amount

```json
{ "idempotency_key": "usual-1", "transaction_id": "22222222-2222-4000-8000-000000000020", "amount": 1700 }
```

Sets the usual amount of the line's recurring charge (its supplier or customer in the line's currency, for the line's project) in major units of that currency (`1700`, `"1,700.00"`; a comma only separates thousands, so `"300,00"` is `validation`, FLOW-1453), positive and under 10,000,000,000; `null` goes back to the amount computed from its months ([0189](../decisions/0189-recurring-split-parts-usual-amount.md)). It replaces the computed usual amount, with the direction's sign, in `get_recurring_schedule`, `get_line_recurring`, `get_expected_months`, `get_recurring_changes`, `get_recurring_this_month`, `get_missing_bills`, `get_line_charges` and the forecast; the day and the pace are unchanged. A charge marked recurring with no complete month yet uses it too, and its arrival is compared with it. It does not make a charge recurring. Output `data`: `transaction_id`, `party`, `project_id` (the charge's), `owner_amount_minor`, `recurring`, `typical_amount_minor` (signed; `null` when the charge does not recur), `typical_amount_source`, `"undo_kind": "line_amount"`, `id` and `write_id`. Refused: `transaction not found` (also another company's line), `no supplier or customer`, `validation`. Undo `kind: "line_amount"` with the transaction id puts back the amount of the same charge from before (none included); `conflict` once it was changed since. Optional `project_id` names another project's charge the line feeds (a split line's part for that project), the only way to reach a charge with no line of its own ([0189](../decisions/0189-recurring-split-parts-usual-amount.md)); a project the line does not feed is refused (`validation`), and the undo keeps that charge.

### set_line_end_date

```json
{ "idempotency_key": "end-1", "transaction_id": "22222222-2222-4000-8000-000000000020", "ends_on": "2027-03-31" }
```

Sets the end date of the line's recurring charge (its supplier or customer in the line's currency, for the line's project; [FLOW-1266](../backlog/tasks/FLOW-1266.md)), `YYYY-MM-DD`; `null` removes it. The charge is not expected on a due day (its usual day, capped at the month's last day) after the end date: `get_expected_months`, the forecast and `get_missing_bills` stop there, and `get_recurring_schedule` and `get_expected_months` say `ends_on` (`get_expected_months` only on a charge that has one). Once the date has passed, or when the charge has not come this month and its next due day is after the date, the charge is not recurring: it leaves `get_recurring_schedule` and every list of recurring charges. Marking it recurring again ([set_line_recurring](#set_line_recurring)) clears an end date that has passed; the undo of that write (`kind: "line_recurring"`) puts it back ([FLOW-859](../backlog/tasks/FLOW-859.md)), unless the owner's word on the end date came after the write: the charge has an end date again, or its end date was written or cleared since, in the app or here ([FLOW-865](../backlog/tasks/FLOW-865.md)). Output `data`: `transaction_id`, `party`, `project_id` (the charge's), `ends_on`, `recurring` (whether the charge still recurs), `"undo_kind": "line_end"`, `id` and `write_id`. Refused: `transaction not found` (also another company's line), `no supplier or customer`, `validation` (a date before today or more than 50 years ahead). Undo `kind: "line_end"` with the transaction id puts back the end date of the same charge from before (none included); `conflict` once it was changed since. Optional `project_id` names another project's charge the line feeds, as in `set_line_usual_amount`.

### answer_recurring_match

```json
{ "idempotency_key": "match-1", "direction": "expense", "party_id": "22222222-2222-4000-8000-000000000020", "match_party_id": "22222222-2222-4000-8000-000000000021", "same": true }
```

Answers a late bill's `suggestion` ([FLOW-430](../backlog/TASKS.md#flow-430), [0179](../decisions/0179-recurring-match.md)). `same: true`: `match_party_id` is the recurring `party_id` under another name, and its lines count as the recurring party's in the late bills, הגיעו החודש, the changes, expected months and `get_line_recurring`. `false`: not the same, and the pair is not suggested again. `null` takes the answer back. Only on the user's word: a different name is never merged by itself. Output `data`: `direction`, `party_id`, `match_party_id`, `same`, `"undo_kind": "recurring_match"`, `id` (the `match_party_id`) and `write_id`. Refused: `party not found`, `already matched` (the suggested party is already the same as another one, or a party in the pair is itself a match). Undo `kind: "recurring_match"` with `match_party_id` puts back the answer from before; `conflict` once it changed since.

### answer_recurring_handover

```json
{ "idempotency_key": "handover-1", "direction": "expense", "party_id": "22222222-2222-4000-8000-000000000020", "currency": "ILS", "project_id": "22222222-2222-4000-8000-000000000040", "to_party_id": "22222222-2222-4000-8000-000000000021", "same": true }
```

Answers a charge's `handover` from `get_expected_months` ([FLOW-1037](../backlog/TASKS.md#flow-1037), [0255](../decisions/0255-recurring-handover.md)): did the recurring charge (`direction`, `party_id`, `currency` and `project_id`, the item's own) move to `to_party_id` (the handover's `party_id`)? Owner or editor. `same: true`: the old charge ends (its own recurring override is "not recurring", which wins over a party-wide "recurring", [0188](../decisions/0188-recurring-switch-per-charge.md)) and `to_party_id`'s charge on the project becomes recurring, so the next months expect the new payee; when the old charge's pace is not `month`, the new charge gets that pace as its own override too (a quarterly charge stays quarterly). `false`: not moved; the old charge counts again in the forecast and the late bills, and the pair is not offered again. `null` takes the answer back and puts the overrides a yes wrote (both charges' recurring, the new charge's pace) back as they were before it. A yes that marks the new charge recurring clears its end date when that has passed; taking the yes back puts that date back too, unless the new charge's end date was set, written or cleared since the answer, and keeps the old charge's end date ([FLOW-865](../backlog/tasks/FLOW-865.md)). Only on the user's word: nothing moves by itself. Output `data`: `direction`, `party_id`, `currency`, `project_id`, `to_party_id`, `same`, `"undo_kind": "recurring_handover"`, `id` and `write_id` (the write). Refused: `validation` (the same party twice, no project, a bad currency), `party not found`, `project not found` (also another company's). Undo `kind: "recurring_handover"` with `id` puts back the answer from before, and the overrides with it; `conflict` once the pair was answered again since (by the answer's `set_at`, so a second yes after a yes counts). The app's RPC `answer_recurring_handover` (with an optional `p_today`, the day the old charge's pace is read on) also returns `answer_set_at`, `prior_same`, `prior_from_recurring`, `prior_to_recurring` and `prior_to_pace` for its ביטול (undo).

### reassign_recurring_charge

```json
{ "idempotency_key": "charge-1", "direction": "expense", "party_id": "22222222-2222-4000-8000-000000000020", "currency": "USD", "charge_project_id": "22222222-2222-4000-8000-000000000040", "project_id": "22222222-2222-4000-8000-000000000041" }
```

Moves every payment of a recurring charge to `project_id`, to `category_id`, or both, the earlier payments too ([FLOW-963](../backlog/TASKS.md#flow-963)); the app's charge page does the same from its פרויקט and קטגוריה rows. Only on the user's word.

- The charge is a supplier or customer (`party_id`, as `get_recurring_schedule` names it; a party answered "the same" with `answer_recurring_match` counts) in one `direction` and `currency`, for one project ([0185](../decisions/0185-recurring-charge-per-project.md)). The server decides which payments: when the party's stream lines reach two projects or more it is split, and `charge_project_id` must be one of them (the schedule row's `project_id`); the charge is then its project's lines, filed there at any date, plus the unfiled lines that join it. The stream reads the last 24 months, so a split party's unfiled payments older than that stay put. Otherwise the charge is every posted line of the party in that direction and currency, at any date, and `charge_project_id` is that row's project or left out.
- A project keeps each payment's category; a category keeps each payment's project. The category's kind is the charge's direction.
- Skipped and counted in `skipped`: a shared cost (split across projects, or waiting for its split), a line split into parts (`split_line`), a payment already so, and, for a project alone, a payment with no category.
- Refused: `project not found` and `category not found` (another company's, or a category of the other kind), `validation` (no project and no category, a direction other than expense or income, a `charge_project_id` that is not the charge's), and `validation` with "too many payments: at most 5000 in one pick".

Output `data`: `{ "batch_key", "changed", "skipped", "split", "results" }`. `split` says whether the party is split by project; each result is `{ "transaction_id", "ok": true, "undo_kind": "reassign" }` for a payment that changed. `undo_batch` with `batch_key` puts every one back; a payment changed since is `conflict` for that row only. Replay returns the stored response.

## Unpaid · FLOW-330

Invoices imported from SUMIT that are still open, and a mark the owner sets when one was paid. SUMIT was removed ([0273](../decisions/0273-remove-sumit.md)): no sync closes these any more, so a mark or a linked Mercury deposit is how one leaves the list. Decision [0133](../decisions/0133-invoice-paid-marks.md).

### list_unpaid

Read. No arguments. The open documents the Unpaid screen shows: SUMIT invoices with an amount still open after their linked receipts and credit notes, oldest first. Customer invoices have `direction` `income` and a positive amount; supplier invoices have `direction` `expense` and a negative one.

Output `data`: `{ "invoices", "totals", "overview" }`. Each invoice is `{ "id", "description", "doc_date", "currency", "direction", "project_name", "customer_name", "open_gross_minor", "open_net_minor", "marked_paid_at", "document_url", "days_open", "match" }`; `days_open` is the days since `doc_date`; `id` is the transaction id, `marked_paid_at` is always `null` (a document marked paid leaves the list, FLOW-1403), and `document_url` is the SUMIT document link on `https://pay.sumit.co.il/` (`null` until a sync reads it). `totals` has one row per currency and direction, `{ "currency", "direction", "open_gross_minor", "marked_gross_minor" }`: the rows listed, and `0` (marked documents are not listed). Customer and supplier amounts never share a total. A document marked paid leaves the list, and clearing its mark lists it again (FLOW-1403).

`match` is the Mercury deposit that paid the invoice, or `null`: a deposit of the same gross amount and the same customer, dated on or after the invoice, not linked to another invoice and not dismissed for this one. It is `null` for a supplier invoice and for a marked one. It is `{ "transaction_id", "date", "account_name", "raw_description", "amount_minor" }`; `account_name` is the bank account's name (`null` when none). The earliest matching deposit is offered.

A linked invoice (`link_invoice_payment`) leaves the list. `overview` is the bar's totals for the company: `{ "issued_since", "billed_minor", "open_minor", "paid_minor", "last_sync_at" }`. `issued_since` is the 1st of last month; `billed_minor` is the income invoices issued since then, `open_minor` their open amount (not marked), `paid_minor` the rest of `billed_minor`. `last_sync_at` was the SUMIT connection's last sync; it is `null` since SUMIT was removed. Amounts are in minor units of the company's currency.

Not returned: a due date and the SUMIT document number (the SUMIT sync stored only the document link).

### set_invoice_paid

Marks one open document paid, or clears the mark.

```json
{ "idempotency_key": "paid-1", "transaction_id": "22222222-2222-4000-8000-000000000030", "paid": true }
```

- `paid: true` marks it (marking again keeps the first time), `false` clears it (clearing an unmarked one changes nothing).
- The mark changes no P&L figure: it takes the document out of `list_unpaid` (and its `open_gross_minor`) and out of `get_dashboard`'s `has_open_imported_invoices` (FLOW-1403). Clearing it lists the document again.
- Refused: `invoice not found` (not a document `list_unpaid` lists, already closed, or another company's).

Output `data`: `{ "transaction_id", "marked_paid", "marked_paid_at", "undo_kind": "invoice_paid", "id" }`. Undo `kind: "invoice_paid"` with the transaction id puts the mark back as it was before this write (with its first time and author) or takes it away. If the mark changed since (cleared, or cleared and set again, for example in the app), undo is `conflict`; a document removed since is `not_found`.

### link_invoice_payment

Links one open customer invoice to the Mercury deposit that paid it. The invoice leaves `list_unpaid`; the deposit pays that invoice only.

```json
{ "idempotency_key": "link-1", "invoice_id": "22222222-2222-4000-8000-000000000031", "transaction_id": "22222222-2222-4000-8000-000000000032" }
```

- The deposit needs the same gross amount as the invoice's open amount, the same customer, and a date on or after the invoice. It must be a Mercury income line of this company.
- Refused: `invoice not found` (not a document `list_unpaid` lists, linked already, or another company's), `payment not matched` (the deposit does not match), `payment already linked` (the deposit pays another invoice), `invoice already marked paid` (the owner marked it paid in cash, so no deposit can pay it).
- A viewer cannot link (`forbidden`); the write needs the write scope and the rate limit.

Output `data`: `{ "transaction_id", "bank_transaction_id", "linked": true, "linked_at", "undo_kind": "invoice_link", "id" }`. Undo `kind: "invoice_link"` with the invoice id takes the link away; if the link changed since, undo is `conflict`.

### dismiss_invoice_match

Says that a deposit is not the payment of one open invoice ("לא זה"). `list_unpaid` stops offering that deposit as that invoice's `match`; the invoice stays open.

```json
{ "idempotency_key": "dismiss-1", "invoice_id": "22222222-2222-4000-8000-000000000031", "transaction_id": "22222222-2222-4000-8000-000000000033" }
```

- Dismissing again keeps the first time. The deposit must be a deposit of this company (`payment not matched` otherwise); the invoice must be listed (`invoice not found`).

Output `data`: `{ "transaction_id", "bank_transaction_id", "dismissed": true, "dismissed_at", "undo_kind": "invoice_dismiss", "id" }`. Undo `kind: "invoice_dismiss"` with the invoice id takes the dismissal away when this write added it; a dismissal that was there before stays. If it changed since, undo is `conflict`.

The app's ביטול after "לא זה" calls `undismiss_invoice_match(invoice, deposit, dismissed_at)`, which has no MCP tool: it is the app's form of this undo (decision 0218 §5), offered only when the app's own `dismiss_invoice_match` call wrote the row (`created: true`).

## Batch · cycle 6

`assign_expenses` applies up to 200 rows in one write. Each item needs `transaction_id` and at least one of `project_id`, `category_id`, `shares[]` or `parts[]`. When `project_id` is set, `category_id` is required and the row behaves like `assign_expense`; with `"unshare": true` (FLOW-150) it moves a shared line to that project as `assign_expense` does, and `category_id` is optional (`unshare` without `project_id`, or with `shares[]` or `parts[]`, is `validation`). When only `category_id` is set, the row behaves like `set_expense_category`, and `remember: true` on it is `validation`, since remember saves a project. Ids are accepted in any case and compared in lower case. When `shares[]` is set, the row behaves like `assign_expense_split`: `category_id` is optional, and `project_id` or `remember` on the same row is `validation`. Duplicate `transaction_id` values in one call are `validation`. A bad row does not block good rows. Each row uses the key `idempotency_key:ordinal`, so `assign_expenses` and `undo_batch` take a key of 1–124 characters. A retry with a split row's `shares[]` in another order replays the stored response. A row with `parts[]` (and only `transaction_id` besides) runs [split_line](#split_line) on that line with the same parts and rules (`parts: []` clears the split); its `undo_kind` is `line_split`. `project_id`, `category_id`, `remember` or `shares[]` on a parts row is `validation`. Parts are hashed in the order sent, since their order is the stored order ([FLOW-312](../backlog/TASKS.md#flow-312)).

```json
{
  "idempotency_key": "batch-1",
  "items": [
    {
      "transaction_id": "22222222-2222-4000-8000-000000000020",
      "project_id": "8c1a0b2e-1111-4000-8000-000000000001",
      "category_id": "c0ffee00-1111-4000-8000-0000000000a1"
    },
    {
      "transaction_id": "22222222-2222-4000-8000-000000000021",
      "category_id": "c0ffee00-1111-4000-8000-0000000000a1"
    },
    {
      "transaction_id": "22222222-2222-4000-8000-000000000022",
      "category_id": "c0ffee00-1111-4000-8000-0000000000a1",
      "shares": [
        { "project_id": "8c1a0b2e-1111-4000-8000-000000000001", "share": 50 },
        { "project_id": "8c1a0b2e-1111-4000-8000-000000000002", "share": 50 }
      ]
    }
  ]
}
```

Output `data`: `{ "batch_key", "ok_count", "error_count", "results" }`. Each result is either `{ "transaction_id", "ok": true, "undo_kind" }` or `{ "transaction_id", "ok": false, "code" }`. A successful `shares[]` row also has `closed_review`. A successful `parts[]` row also has `parts`, the stored parts in minor units as `split_line` returns them ([FLOW-133](../backlog/TASKS.md#flow-133)).

### undo_batch

```json
{ "idempotency_key": "undo-batch-1", "batch_key": "33333333-3333-4000-8000-000000000003" }
```

Undoes every successful row from an `assign_expenses`, `set_lines_pnl`, `set_lines_cash`, `create_projects`, `create_categories` or `reassign_recurring_charge` batch through `mcp_undo`, newest first. Each result names its row by `transaction_id`, or by `id` and `name` (and `kind` for a category) for a created project or category. A split row goes back to its shares, category and open review from before the split. A `parts[]` row goes back to the parts from before, or to none. A `parts[]` or `set_lines_pnl` row undoes only the batch's own write: when a later `split_line` (or `set_line_pnl`) on that line is still live, the row is `conflict` and the later write stays; undo that one first. A row whose own write was already undone is `not_found`. Batches stored before [FLOW-133](../backlog/TASKS.md#flow-133) still undo the newest write on the line. Another company or a missing batch is `not_found`. A row changed since assign is `conflict` for that row only. Replay returns the stored response.

## Team · FLOW-601

A company has an owner and members, each an editor or a viewer ([0167](../decisions/0167-team-members.md)). An editor's token could do every bookkeeping write here; the team, the company's name and currency, connectors and Jev settings stay the owner's. A token is for the owner's company it was made in.

### get_setup_suggestions

`get_setup_suggestions`, no arguments ([FLOW-514](../backlog/TASKS.md#flow-514), migration `20261016192902_setup_suggestions.sql`). Read tool. The first-time setup's two suggestions, from the company's bank lines. Output `data`: `projects` (project names found in the lines; `[]` until a bank source is chosen) and `lenders[]`: recurring suppliers the company pays in its own currency in at least three months, with no loan of the same name yet. Each has `name`, `monthly_agorot` (positive minor units of the company's currency, the usual amount) and `since` (the date of its first line). Suggestions only: ask the owner before creating a loan or a project from one. A failed read returns `refused`, as the other reads do; a user with no company gets no data.

### Inviting and roles

Inviting people and changing a member's role are done in the app (Settings, צוות), not by MCP keys: there is no `invite_member` or `set_member_role` tool, and the database refuses both for a key ([0241](../decisions/0241-mcp-keys-cannot-invite.md)). `remove_member` stays, since it only takes access away and has undo. An earlier invite can still be cancelled with `undo` `kind: "invite"` while it is pending; an earlier role change is put back in the app.

### list_team

No arguments. Output `data`: `{ "company_id", "role", "can_manage", "members": [{ "user_id", "name", "email", "role", "you" }], "invites": [{ "id", "email", "role", "created_at" }] }`. Members list the owner first. `name` is the Google profile name, else the email. `invites` are the pending ones, and only the owner sees them.

### remove_member

```json
{ "idempotency_key": "rm-1", "member_id": "4f1c2d3e-5a6b-4c7d-8e9f-0a1b2c3d4e5f" }
```

The owner only; the member loses access at once. Output `data`: `{ "user_id", "prior_role", "undo_kind": "member_remove" }`. Undo adds them back with that role, a `conflict` if they are a member again.

## Not in tools/list

`collapse_expense`, `bulk_assign`, and `skip_review` wait. So do `delete_transaction` and `create_company`. Only `sync_bank` calls an internal Flow function; no tool calls a third party directly.

`delete_company` is never a tool ([0194](../decisions/0194-delete-company-danger-zone.md), amending [0095](../decisions/0095-mcp-first.md)): deleting a company cannot be undone, so only the owner does it, in the app, by typing the company's name. The RPC refuses a flow-mcp token (`forbidden`).
