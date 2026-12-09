// MCP tools: the tool descriptions and input schemas each scope lists (toolsFor).
// Split out of tools.ts (FLOW-807). Decision 0080.
import { READ_TOOL_NAMES, SYNC_STATUS_TOOL, UNDO_KINDS, WRITE_TOOL_NAMES } from "./tools_schemas.ts";
import { LEDGER_READ_SPECS, LEDGER_WRITE_SPECS } from "./tools_ledger_specs.ts";
import { THREAD_READ_SPECS, THREAD_WRITE_SPECS } from "./tools_thread.ts";
import { MEMBER_SHARE_READ_SPECS, MEMBER_SHARE_WRITE_SPECS } from "./tools_member_share.ts";
import { PROPERTY_READ_SPECS, PROPERTY_WRITE_SPECS } from "./tools_property.ts";
import { HANDOVER_WRITE_SPECS } from "./tools_handover.ts";
import { END_DATE_WRITE_SPECS } from "./tools_end_date.ts";
import { FORECAST_READ_SPECS } from "./tools_forecast_read.ts";
import { UTILITY_READ_SPECS, UTILITY_WRITE_SPECS } from "./tools_utility_refunds.ts";
import { HELD_REVIEW_NOTE, HELD_WRITE_SPECS } from "./tools_held.ts";
import { NOT_RELEVANT_WRITE_SPECS } from "./tools_not_relevant.ts";
import { LOAN_REVIEW_WRITE_SPECS } from "./tools_loan_review.ts";
function toolSpec(name: string, description: string, properties: Record<string, unknown>, write = false) {
  return {
    name,
    description,
    inputSchema: { type: "object", properties, additionalProperties: false },
    annotations: write
      ? { readOnlyHint: false, destructiveHint: true, idempotentHint: true }
      : { readOnlyHint: true, destructiveHint: false, idempotentHint: true },
  };
}

export function isWriteTool(name: string): boolean {
  return (WRITE_TOOL_NAMES as readonly string[]).includes(name);
}

function readTools() {
  return [
    toolSpec("get_started", "Start here: the map of every tool you can call, grouped, with the common workflows step by step and the rules for writes.", {}),
    toolSpec("list_projects", "Projects and their profit for a period, and groups[] (FLOW-406: each project group's id, name, sort_order, project_count, income, direct, shared and profit, and by_currency, the sum of its projects' rows; every group, an empty one too). Each project has group_id (null when none). Omit both dates for all time. Amounts in *_agorot are ILS only. by_currency gives each currency's P&L in minor units (cents for USD). basis is invoiced or cash (default the company's date choice, set_cash_basis: paid is cash, invoice is invoiced; the app counts the same); the output echoes basis.", {
      from: { type: "string" },
      to: { type: "string" },
      basis: { type: "string", enum: ["cash", "invoiced"] },
    }),
    toolSpec("get_project", "One project's P&L, categories, and its 40 newest lines, for all time or for a period (from and to, YYYY-MM-DD, both or neither). With the same dates and basis it matches the list_projects row. id is the project id from list_projects. basis is invoiced or cash (default the company's date choice, like list_projects and get_totals); the output echoes basis and carries group_id, the project's group (from list_project_groups), or null, and not_relevant, the kinds the user marked not relevant (arv, budget; [] when none; set_project_not_relevant). Amounts in *_agorot are ILS only. by_currency and categories_by_currency are in minor units per currency (cents for USD). Expense categories kept out of the P&L are not in categories or the totals; they are listed in excluded_categories_by_currency. Kept-out project income is listed by category in excluded_income_by_currency (positive minor units). A guessed (category_suggested) kept-out category still counts until it is confirmed. Each transaction carries its currency, its line_status (pending or posted) and its full line amount, including pending lines and the whole of a shared line. transactions also lists lines with a split_line part filed to this project; parts_minor is the sum of a split line's parts on this project, signed against the line's own kind: a reversal part counts minus (0 when none is here, null for an unsplit line). kept_out is true when no part of the line counts in this project's P&L (a kept-out category, or the owner took the line out). other_currencies count counts each bank line once. loans lists the loans filed under this project (id, name, currency, balance_minor); it does not change the P&L numbers. investment is in the project's investment currency (currency, default ILS; set_project_investment), in minor units of it: purchase_minor, arv_minor, value_minor and value_date (null until set), rehab_minor (all time, cash basis, in that currency: posted, paid costs filed or shared to the project whose category counts as rehab, see set_category_rehab; loan payment parts, fees included, stay out unless their category is switched on; not limited by from, to or basis), rehab_by_category (rehab_minor by category, largest first: category_id, name, hidden, amount_minor; category_id null for lines with no category; the rows add up to rehab_minor), rehab_other_currencies (the same in other currencies), loan_balance_minor (open loans in that currency filed under the project), loan_balance_other_currencies (open loans in other currencies, not added in), forced_equity_minor (ARV - purchase - rehab) and current_equity_minor (value - loan balance), each null while a figure it needs is missing; forced is also null when rehab_other_currencies has a cost, and current when loan_balance_other_currencies has a loan. A project outside the company is not_found.", {
      id: { type: "string" },
      basis: { type: "string", enum: ["cash", "invoiced"] },
      from: { type: "string" },
      to: { type: "string" },
    }),
    toolSpec("get_project_categories", "One project's expense categories month by month, to spot what looks off. id is the project id from list_projects; months is how many complete months to look back (3 to 12, default 6). Returns months (the first day of each complete month, oldest first), this_month and today, and categories[]: id, name, group_name (set_category_group), currency, this_month_minor (so far), months_minor (one per month, 0 when none), months_seen (months with a cost), expected_minor (the median of those months, only when there are at least 3), typical_day, and flag: high (this month is above 1.5 x expected and at least ILS 200 / 50 in other currencies above it), new (a cost of at least ILS 500 / 150 after none in the months), missing (expected, past its typical day, nothing yet) or null. Amounts are positive minor units per currency, by document date, the same parts as get_project's categories (approved lines, split parts and the project's share of shared lines, P&L only). The company currency's rows come first. A project outside the company is not_found.", {
      id: { type: "string" },
      months: { type: "integer" },
    }),
    toolSpec("list_project_groups", "The company's project groups (FLOW-406), in order: id, name, sort_order and project_count. A project is in at most one group (set_project_group); groups don't nest.", {}),
    toolSpec("get_project_group", "One project group's P&L for all time or a period (from and to, YYYY-MM-DD, both or neither): its figures as in list_projects groups[], and projects[], the list_projects rows of its projects with the same dates and basis. id is from list_project_groups. basis is invoiced or cash (default the company's date choice, like list_projects). A group outside the company is not_found.", {
      id: { type: "string" },
      basis: { type: "string", enum: ["cash", "invoiced"] },
      from: { type: "string" },
      to: { type: "string" },
    }),
    toolSpec("list_categories", "The company's categories. rehab is the category's rehab switch (true, false, or null for the default) and in_rehab whether it counts as rehab (set_category_rehab). lines is how many lines on the books are in it (whole or by a split part; delete_category sends these back to review), split_lines how many of them have a split part in it, and loan_used whether a loan uses it (delete_category refuses). in_cash says whether the category counts in the cash view (set_category_cash).", {}),
    toolSpec("list_review", "Open review items. id is the review id. transaction_id is the ledger id. meta is the line's bank details (see get_expense). supplier matches part of the supplier's name, or of the customer's (customer_name) on an income line. An invoice and the receipts that pay it are one item: receipts lists them (transaction_id, doc_date, amount_gross, currency), paid is true when they cover the invoice, paid_on is the last receipt's date; approving the invoice files its receipts too. forecast_match is null, or the line the user added to a project's forecast that this bank line came as (month YYYY-MM, amount_minor expected, unsigned, category_name, project_name): the sync suggested that category and, on a bank expense, that project (on other lines the project stays empty). line_status is the line's own status (pending, posted or void). held is null except on a row with " + HELD_REVIEW_NOTE, {
      direction: { type: "string", enum: ["expense", "income"] },
      reason: { type: "string" },
      supplier: { type: "string" },
      query: { type: "string" },
      from: { type: "string" },
      to: { type: "string" },
      limit: { type: "integer" },
      offset: { type: "integer" },
    }),
    toolSpec("get_expense", "One ledger row, including its allocations; for a split line, line_split.parts (each part names its percent, project_id, project_name, rest and gross_up only when set (rest and gross_up as true), and a missing key is null or false; the parts are what counts: shares left from before the split move to allocations_superseded, and allocations is then empty); and its loan split. loan_split is null, or the parts of a loan payment: by_parts says whether the P&L counts the line by its parts, and then each part's in_pnl says whether that part counts (the principal is kept out). in_pnl says whether the line counts in the P&L, in_pnl_override is its own override (null follows the category), and category_excluded_from_pnl is the category flag; category_suggested is true while the category is only a guess, and a guessed kept-out category still counts. pnl_state is in, out, or mixed: a line split by category with a part kept out, or a loan payment counted by its parts, is mixed. in_cash_override is the line's cash view override (set_line_cash; null follows the category) and cash_state is in, out, or mixed (a line split across categories in and out of the cash view); it describes the switch, not whether the line falls in a given month. meta is the line's bank details: method (card, ach, wire, check, transfer, other, or null when the provider gave none), card_last4 (only the last 4 digits), card_name (the nickname the owner gave that card in the bank, often a property or a purpose: a strong hint for the project and category), memo, account (the bank account's name), counterparty, and bank_description (the bank's original text); a field is null when unknown. transaction_id is the ledger id.", {
      transaction_id: { type: "string" },
    }),
    toolSpec("search_expenses", "Search pending review rows, filed rows, or both (income too). id is the ledger id. meta is the line's bank details (see get_expense). query matches the description, supplier or customer, in any case. Optional filters: from and to (YYYY-MM-DD, by document date, both ends included), direction (income or expense), project_id (the line's project, a share of a shared cost on it, or a split part on it; none for lines on no project), category_id (the line's category, or a split or loan split part in it; none for lines with no category and no parts; a parent category also matches its sub-categories' lines unless category_exact is true), and the amount, the bank amount without its sign in the line's own currency: amount finds one figure, amount_min and amount_max a range (both ends included; not with amount), each in major units, so 6245.12 finds a $6,245.12 payment or deposit; or the same in minor units like the rest of the API, amount_minor, amount_min_minor and amount_max_minor (624512 finds it too; not mixed with the major fields). When nothing matches and a major-unit value is a whole number of 100000 or more, the result has hint, saying how to pass it as minor units. filed and all rows, newest first, also have currency, amount_gross (the signed bank amount, in minor units), amount_original, line_status, customer_name, waiting_review, kept_out, split_parts (line split parts, 0 when whole) and loan_matched. pending rows are list_review rows; with a filter they come newest first.", {
      scope: { type: "string", enum: ["pending", "filed", "all"] },
      query: { type: "string" },
      limit: { type: "integer" },
      offset: { type: "integer" },
      from: { type: "string" },
      to: { type: "string" },
      direction: { type: "string", enum: ["income", "expense"] },
      project_id: { type: "string" },
      category_id: { type: "string" },
      category_exact: { type: "boolean" },
      amount: { type: ["number", "string"] },
      amount_min: { type: ["number", "string"] },
      amount_max: { type: ["number", "string"] },
      amount_minor: { type: ["integer", "string"] },
      amount_min_minor: { type: ["integer", "string"] },
      amount_max_minor: { type: ["integer", "string"] },
    }),
    toolSpec("get_totals", "Company totals for a period. Omit both dates for all time. Amounts in *_agorot are ILS only. by_currency gives each currency's P&L in minor units (cents for USD). direct + shared + overhead + unassigned expense = expense. unassigned is income with no project, and cost with no role, a project role and no project, or a shared role and no split. groups[] is as in list_projects (FLOW-406). basis is invoiced or cash (default the company's date choice, set_cash_basis: paid is cash, invoice is invoiced; the app counts the same); the output echoes basis.", {
      from: { type: "string" },
      to: { type: "string" },
      basis: { type: "string", enum: ["cash", "invoiced"] },
    }),
    toolSpec("list_loans", "Loans in the company with current principal balance, in the saved order (by name until reorder_loans changes it; a loan added since goes last). flagged_parts counts loan parts waiting for review (they do not lower the balance) and flagged_transaction_ids names their lines, both leaving out removed or void lines. payment_minor is the monthly payment (for interest_only when its months are the term: interest plus escrow; the principal is due in the last schedule row). project_id and project_name show the project a loan is filed under, or null. status is open, paid_off or closed, and closed_on is the day it ended (null while open). include_closed false lists open loans only (default true). interest_category_id, escrow_category_id and principal_category_id (with *_name) are the loan's own categories for its payment parts, or null for the defaults. fees_category_id (with fees_category_name) is the category for a payment's fees part, or null when the loan names none (then each attach with fees must name one). kind is amortizing, interest_only (with interest_only_months), balloon (with amortization_months) or demand (term_months and payment_minor null); rates lists the loan's rate changes (id, effective_date, annual_rate_ppm), oldest first; accrued_interest_minor is what an open demand loan owes in interest today (accrued_as_of, UTC): interest earlier payments left unpaid plus what accrued since the last payment or the start, daily on actual/365, as get_loan_schedule's accrued.interest_minor; null for other kinds (their interest is in the schedule rows), for a closed loan, and when its payments could not be read.", {
      include_closed: { type: "boolean" },
    }),
    toolSpec("get_loan_schedule", "Amortization rows for one loan (from and limit page them; kind says which kind it is). Interest uses the rate in force on each row's date (set_loan_rate); a rate change recasts the payment over the months left (for an amortizing loan whose payment is below the term annuity, over the months left in the amortization period that payment implies, so the balloon stays at the term). An interest_only loan's first interest_only_months rows pay interest and escrow only; a balloon loan's last row pays the rest of the balance. A demand loan has nothing scheduled ahead: rows are the payments attached so far (oldest first, with the balance after each), and accrued is the interest due on as_of (YYYY-MM-DD, default today): carried (interest earlier payments left unpaid, simple interest) plus what accrued from the last one (or the start), daily on actual/365, with since, days, carried, interest and balance.", {
      loan_id: { type: "string" },
      from: { type: "integer" },
      limit: { type: "integer" },
      as_of: { type: "string" },
    }),
    toolSpec("get_loans_paid", "What each loan paid, part by part: since it started (period all, the default) or in one calendar year (period year, with year, default this year in UTC). loans[] has loan_id, name, currency, status, closed_on, kind, principal_minor, balance_minor, payments (attached payments in the period), splits_saved (false when no payment is attached, so only the principal is known) and paid {principal_minor, interest_minor, escrow_minor, fees_minor, total_minor}. Since the start, principal is principal_minor less balance_minor (not below zero); in a year, the principal parts of that year's payments. Interest, escrow and fees are the saved splits of the attached payments, parts waiting for review included. totals[] sums the open loans per currency: open_loans, start_debt_minor (all: the principal; year: today's balance plus the year's principal), balance_minor and paid. Loans that are not open are listed but left out of totals. Read only; amounts in minor units.", {
      period: { type: "string", enum: ["all", "year"] },
      year: { type: "integer" },
    }),
    syncStatusSpec(),
    ...PROPERTY_READ_SPECS,
    ...MEMBER_SHARE_READ_SPECS, ...UTILITY_READ_SPECS,
    toolSpec("get_breakdown", "Income or expenses for a period, grouped by category, project, or payer (supplier or customer). Omit both dates for all time. basis is invoiced or cash (default the company's date choice, like get_totals); the output echoes basis. Without group: totals[], groups[] ({key, name, currency, amount_minor, count, shared}), excluded[] (kept-out categories, not in the totals), review_count. totals match get_totals. Under project, key is a project id, overhead, or unassigned; shared marks a project holding a share of a shared cost. A null name means no category, payer, or project. With group (a key from groups) and currency (default the company currency): that group's lines, newest first, in rows[] with has_more, and total_minor and count for the whole group; a line's parts on different projects are separate rows. With group_by category, projects[] ({key, project_id, name, total_minor}, largest first) is the whole group by project as get_pnl_statement by_project counts it (a split line by its parts, a shared cost by its allocations); key is a project id, overhead, unassigned or null (no project); [] with project_id or excluded (FLOW-989). excluded true lists the kept-out lines instead. amount_minor is in minor units (agorot, cents), positive for income and for a normal expense. A loan payment with a valid split counts by part. level parent (with group_by category, FLOW-406) folds each sub-category into its parent: key is the parent's id and its lines are its own and its sub-categories'; the default level category keeps one group per category. project_id (with group or excluded, group_by category only, FLOW-165) gives one project's lines: its own and its allocation of a shared cost, as get_pnl_statement reads a project; another company's project is not_found.", {
      direction: { type: "string", enum: ["income", "expense"] },
      from: { type: "string" },
      to: { type: "string" },
      group_by: { type: "string", enum: ["category", "project", "payer"] },
      level: { type: "string", enum: ["category", "parent"] },
      basis: { type: "string", enum: ["cash", "invoiced"] },
      group: { type: "string" },
      currency: { type: "string" },
      excluded: { type: "boolean" },
      limit: { type: "integer" },
      offset: { type: "integer" },
      project_id: { type: "string" },
    }),
    toolSpec("get_jev_status", "The Jev AI tagger for this company: enabled, mode (off, shadow or auto), threshold, daily_call_cap and calls_today (calls per UTC day), last_run_at, lines_without_suggestion (open expense and income lines in review that Jev has not labelled yet), lines_not_retried (of those, lines Jev refused as invalid: not sent again until the line changes, 30 days at most), prefilled_today (lines Jev auto filled this UTC day, not undone) and prefilled_open (lines still open in review that hold Jev's auto fill). In auto mode Jev fills a project and category at or above the threshold (a loan category is never filled on a whole line: the payment is split onto the one loan it matches instead, decision 0254), but never on a line SQL flags unless Jev scored that flag below 0.5; it never approves a line, and undo_jev_prefill takes a fill back. It runs within about 5 minutes after a bank sync, up to the daily cap.", {}),
    toolSpec("get_jev_accuracy", "How often Jev's suggestions matched what the owner filed, for lines resolved in a period (from and to are YYYY-MM-DD, by the UTC day the review was approved or changed; omit both for all time). lines counts resolved lines that had a Jev suggestion. all_matched counts lines where every compared field matched. project_compared/project_matched and category_compared/category_matched count each field; a shared, overhead or multi-project line is not compared on project, and a line split by category is not compared on category. at_threshold has lines and all_matched for suggestions at or above the company's threshold, which is what auto mode would pre-fill. bands splits by confidence: high from 0.9, medium from 0.7, low below.", {
      from: { type: "string" },
      to: { type: "string" },
    }),
    toolSpec("get_profit_months", "Profit per calendar month, newest first, for the company or one project (project_id from list_projects). from and to are YYYY-MM-DD, both or neither (neither: from the first month with a line to this month); at most 240 months. basis is invoiced or cash (default the company's date choice, like get_totals); the output echoes basis. Each month has month (YYYY-MM), from and to (cut to the range), open (the current month), and by_currency[] (currency, income_minor, expense_minor, profit_minor; ILS first and always present). The company's months add up to get_totals for the range; a project's add up to get_project for the range (income less direct and shared cost). For a project, each month also has overhead_share_agorot, its ILS share of that month's overhead weighted by that month's income on the same basis (null when no project has income that month, 0 when only this one has none), and the output has after_overhead. by_currency[] at the top sums the months.", {
      from: { type: "string" },
      to: { type: "string" },
      basis: { type: "string", enum: ["cash", "invoiced"] },
      project_id: { type: "string" },
    }),
    toolSpec("get_project_cash_months", "One project's monthly cash view (the project page's תזרים), in get_cash_months' shape: newest first, the current month included. project_id from list_projects; months 1 to 24 (default 4). A line filed or split to the project counts whole (its part); a shared line counts the project's allocation share of its gross, so the project's figures are its own part, never the whole bank amount. profit_minor is the project's profit for the month on the company's basis (income less direct and shared cost, as get_profit_months with project_id), before the overhead share. not_in_profit_minor and not_in_profit_categories are get_cash_months' לא נספר ברווח for the project. not_found for a project of another company or an unknown one.", {
      project_id: { type: "string" },
      months: { type: "integer" },
    }),
    toolSpec("get_project_cash_lines", "The lines behind a get_project_cash_months figure, in get_cash_lines' shape and arguments plus project_id (side not_in_profit included). A shared line's amount_minor is the project's share, and its row has shared true.", {
      project_id: { type: "string" },
      month: { type: "string" },
      side: { type: "string", enum: ["in", "out", "excluded", "not_in_profit"] },
      currency: { type: "string" },
      limit: { type: "integer" },
      offset: { type: "integer" },
    }),
    toolSpec("get_cash_months", "The monthly cash view (תזרים): money that moved in and out per calendar month, newest first, the current month included. months is how many (1 to 24, default 6). year (FLOW-417, instead of months) gives that calendar year's months, newest first: all 12 for a past year, January to this month for this one; a later year is a validation error. to_day (FLOW-364, 1 to 31, not with year) adds previous_to_day: the month before the current month, up to the same day of it (a day past the month's end is its last day), as month (YYYY-MM-DD), day and by_currency[] (currency, in_minor, out_minor), one row per currency with money in or out, in no set order (a missing base currency reads as 0). Amounts are gross (VAT included), in positive minor units per currency, nothing converted. Returns basis (the company's cash basis: paid counts a line in its payment month, and an open invoice is not cash yet; invoice counts it in its document month; set_cash_basis), base_currency, and months[]: month (YYYY-MM-DD, the first day) and by_currency[] (the base currency first and always present): in_minor, out_minor, net_minor (in less out), profit_minor (the month's P&L net profit on the company's basis, as get_profit_months without a basis), and excluded_count, excluded_in_minor, excluded_out_minor for lines left out of the view (owner's transfers, credit card bill payments, money received from a loan, and lines or categories switched off with set_line_cash or set_category_cash). not_in_profit_minor is net_minor less profit_minor (the cash profit leaves out, so the two add up to the month), and not_in_profit_categories[] (name, amount_minor signed like net, largest first) is the cash in the view that the P&L leaves out (renovation kept out of profit, owner's capital, loan principal); VAT and lines out of the view but in profit are the rest. Loan payments count whole, principal included. Every line counts once: a line split, or a loan payment's parts, by their parts.", {
      months: { type: "integer" },
      year: { type: "integer" },
      to_day: { type: "integer", minimum: 1, maximum: 31 },
    }),
    toolSpec("get_weekly_summary", "One week's summary (FLOW-517), what the weekly summary sheet shows when the Sunday push is tapped: a week runs Sunday to Saturday, Israel time. week_start is its Sunday (YYYY-MM-DD; a non-Sunday or a future week is a validation error); left out, the week that just ended. Returns week_start, currency (the base currency), lines (synced lines that came in during the week, by when they arrived), auto_approved (of those, how many never needed a review), week_waiting (of those, how many still wait), waiting (the whole review queue now, as list_review counts it), in_minor and out_minor (the cash view's money in and out for the week, as get_cash_months counts a month, gross, in minor units), profit_minor (the week's net profit on the company's basis, as get_cash_months' profit_minor) and kept_out_minor (in less out less profit: what the cash view counts and profit leaves out), prev_profit_minor (the week before's profit, null before the books start), alert (the active project most over budget by percent, as list_projects counts spent: project_id, name, spent_minor, budget_minor; null when none is over) and more_over_budget (how many other active projects are over budget). Lines waiting for review count in the sums, as on Home.", {
      week_start: { type: "string" },
    }),
    toolSpec("get_cash_years", "The cash view's whole history (FLOW-417): money in and out since the company's first cash month and per calendar year, on the company's cash basis (as get_cash_months), through the end of this month. Returns basis, base_currency, this_month and first_month (YYYY-MM-DD, the first day; first_month is null when no line counts in cash yet), by_currency[] (the total since first_month: currency, in_minor, out_minor, net_minor; the base currency first and always present) and years[] newest first, from first_month's year to this one, empty years included: year and by_currency[] in the same shape. A year's months (get_cash_months with year) add up to its row.", {}),
    toolSpec("get_cash_lines", "The lines behind a get_cash_months figure, newest first. month (required) is YYYY-MM (or a date in it), side (required, one per call) is in, out, excluded (left out of the view) or not_in_profit (in the view but left out of the P&L, as get_cash_months not_in_profit_categories counts them), currency defaults to the company's base currency. At most 100 rows a call: limit 1 to 100 (default 40) and offset page through rows[]; while has_more is true, call again with offset + limit. Each row: transaction_id, part (a loan payment has a row per part: principal, interest, escrow or fees; a line split's parts on one side are one row), description, supplier_name, project_name, category_name, doc_date, cash_month_date, currency, amount_minor (gross, positive), side, source, kept_out, line_minor (the whole bank line, gross and positive, on a loan part's row and on a split line's row; else null) and parts (on a split line's row, the parts it counts: name and amount_minor, signed like the row; else null), pending (true while the row's transaction has an open review) and in_pnl (false when the row is left out of the P&L, as on not_in_profit, and for a category kept out of profit). On not_in_profit a loan payment's principal row is that part alone, out of line_minor.", {
      month: { type: "string" },
      side: { type: "string", enum: ["in", "out", "excluded", "not_in_profit"] },
      currency: { type: "string" },
      limit: { type: "integer" },
      offset: { type: "integer" },
    }),
    toolSpec("match_lines", "Reconcile an outside ledger export against Flow in one read (FLOW-213). rows (1 to 500) are {date (YYYY-MM-DD), amount_minor (a non-zero integer in minor units; the sign is ignored), ref (optional text up to 200 characters, echoed back)}. A row matches a Flow line of the same gross amount without its sign, in currency (default the company's base currency), whose document date or payment date is within window_days (0 to 31, default 5) of the row's date; direction (income or expense) narrows the lines. Removed and void lines never match; pending (waiting for review) lines do. Each row is paired with at most one line and each line with at most one row, closest dates first, then by row order. Returns currency, window_days, direction, from and to (the rows' first and last date), rows[] (index, date, amount_minor, ref, match: the paired line or null, candidate_count, candidates: up to 5 lines, closest first), matched_count, unmatched_rows (indexes of the rows with no pair), unclaimed_count and unclaimed_lines (up to 200 lines dated from to to that no row took, oldest first). A line has transaction_id, doc_date, cash_date, amount_minor (the signed gross: income positive, expense negative), currency, direction, line_status, party (supplier or customer), description, project_name (null for a shared or split line), pnl_role, category_name, and day_diff on a match or candidate. Read only.", {
      rows: {
        type: "array",
        minItems: 1,
        maxItems: 500,
        items: {
          type: "object",
          properties: { date: { type: "string" }, amount_minor: { type: "integer" }, ref: { type: "string" } },
          required: ["date", "amount_minor"],
          additionalProperties: false,
        },
      },
      window_days: { type: "integer", minimum: 0, maximum: 31 },
      direction: { type: "string", enum: ["income", "expense"] },
      currency: { type: "string" },
    }),
    toolSpec("get_anomalies", "Flags on the open review lines (newest 500), found in SQL: duplicate (another posted line of the same supplier or customer, document kind, gross amount and currency, within 7 days, not an invoice and its own receipt; other_transaction_id, other_doc_date), amount_spike (at least 3 times the median of that supplier's or customer's last 12 lines in the year before, and at least 100.00 more; typical_amount_minor, ratio), new_party_large (the first line of a supplier or customer, at or above the company's 90th percentile posted line over the year up to the newest open line; company_p90_minor). Each item has transaction_id, kind and jev_score (0 to 1: how likely Jev thinks the flag is a real problem, scored in the same call that labelled the line; null when Jev did not score it). A flag is a reason to look, not an error; the owner decides.", {}),
    toolSpec("get_jev_suggestions", "Jev's suggestions on the open review lines (newest 500 that have one): transaction_id, direction (expense or income), project_id and project_name, category_id and category_name (null when Jev did not answer), no_project (true when Jev answered no project: overhead, or not one project), confidence, reason, party_filings and matching_filings, anomaly_score (Jev's score of an anomaly flag on that line, or null), and prefilled (true when Jev auto filled this line and it was not undone; undo_jev_prefill takes it back). reason comes from SQL: same_as_last (the suggestion equals how the owner filed this supplier or customer last time), usual_for_party (it equals at least 2 of the last 5 filed lines), new_party (nothing filed yet for that party), model_only (none of these), forecast_line (the line is one the user added to a project's forecast and the suggestion agrees with it; forecast_month is that month, YYYY-MM, null on any other reason; it comes first). Jev only suggests; it never approves a line, and assign_expense or assign_expenses is still how a line is filed.", {}),
    toolSpec("get_missing_bills", "Recurring suppliers and customers whose due month has come with no line yet, after their usual day plus 5 days in the due month (Israel time; on the month's last day when that falls later). Monthly ones (a line in at least 3 of the last 6 complete months and in one of the last 2) are due every month; a pace of every 2 months, quarter or year (set_line_pace, or detected) is due one pace after the last bill. A party the owner marked recurring (set_line_recurring) counts too, and one marked not recurring never does. Alerts the token's user dismissed in the app are left out. Each has direction, party_id, party_name, supplier_id and supplier_name (null for income), currency, typical_amount_minor (median net per bill, negative for expenses), typical_day, due_month, expected_by, months_seen, last_doc_date, last_amount_minor, project_id, project_name, category_id, category_name, source (auto: found by the rule; user: marked by the owner), pace, pace_source, alert_key and suggestion: null, or a party that may be this one under another name (party_id, party_name, transaction_id, doc_date, amount_minor of its newest line), first seen in the due month or the month before, with a name alike and an amount within 50% of the usual. Ask the user, then answer_recurring_match. A charge whose payment came this month under another party on the same project (get_expected_months handover, FLOW-1037) is not late and is left out; ask the user, then answer_recurring_handover.", {}),
    toolSpec("get_forecast", "The month-end forecast (צפי, FLOW-141) for one month (YYYY-MM, default this month in Israel time; up to 12 months after this one, a later one is refused: validation): the cash net is not in it, only what is still to come. Output: month, base_currency (ILS), income[] and expense[] (largest first; key, direction, kind (recurring, invoice or added), pace (a recurring charge's or an added line's: once, month, 2months, quarter or year; null for an invoice), name, currency, usual_minor, minor (the number the forecast uses, unsigned), day, due_on, moved_out, overridden), small (recurring charges under 100 shekels: count, total_minor, items), moved[] (moved to next month, not counted), income_total_minor, expense_total_minor (both unsigned, small included in expense) and changed (how many items the owner changed). Items: recurring parties due this month (from next_due_month, every pace months; a late one included) and not yet seen, and open customer invoices. A charge with a handover (get_expected_months, FLOW-1037: its payment came this month under another party) is not listed until the user answers with answer_recurring_handover. The projects' forecast edits of the month count too (decision 0240, as get_project_forecast_edits lists them): a line added to a project's forecast is an item (kind added, key added:<edit id>) until the bank line that came as it is in; a recurring charge removed from its project's forecast (a charge with no project: the overhead project's) is not listed; a changed amount is its usual_minor. Optional today (YYYY-MM-DD, default today in Israel time): the day the charges are counted as due or seen against (with no month, its month is the default). Figures are whole minor units. See get_company_forecast for the months after this one, summed per project.", {
      month: { type: "string", pattern: "^\\d{4}-(0[1-9]|1[0-2])$" },
      today: { type: "string", pattern: "^\\d{4}-\\d{2}-\\d{2}$" },
    }),
    ...FORECAST_READ_SPECS,
    toolSpec("get_project_forecast_edits", "A project's edits of its next-month forecast (ProfitNext; the forecast is its recurring charges from get_expected_months with project_id (a loan payment left out), each open loan's interest and escrow for the month as the loan page's next payment shows it, from the balance in the books: the schedule recast from list_loans' balance_minor from the payment due today or later, so it can differ from get_loan_schedule after an extra principal payment (rows keyed avg:<category_id> of the loan's interest and escrow categories, decision 0190), and the six-month average of each other expense category from get_project_categories; a loan payment's principal never counts). project_id and month (YYYY-MM, up to 12 months after this one in Israel time, the forecast's last month; a later one is refused: validation). Output: project_id, month, edits[] (the ones that apply to that month): id, kind (change: row_key's amount becomes amount_minor; remove: row_key is out from start_month on, until it is restored; add: a line of category_id, category_name, direction and amount_minor, its row key add:<id>), row_key (rec:<direction>:<party_id> for a recurring charge, avg:<category_id> or avg:none for an average), amount_minor (unsigned), pace (once, month, 2months, quarter or year) and start_month; an add also has matched_transaction_id, the bank line that came as it in that month (null while none has). A paced edit applies every pace months from start_month; for one row the latest start wins.", {
      project_id: { type: "string" },
      month: { type: "string", pattern: "^\\d{4}-(0[1-9]|1[0-2])$" },
    }),
    toolSpec("get_company_next_month_inputs", "The inputs of the company's next-month forecast (FLOW-216; Home's החודש הבא card, the Projects tab's card and צפי figures, the company profit page's card), as company_next_month_inputs returns them. Optional today (YYYY-MM-DD, default today in Israel time). Output: today, month (next month, YYYY-MM), overhead_project_id, projects[] (each active project but the overhead one: project_id, categories[] of id, name, currency, months_minor), general[] (the months of the expense lines with no project or under the overhead project, less a recurring charge's lines a project counts), edits[] (next month's edits, each with project_id; get_project_forecast_edits' shape) and rest_edits[] (every edit that applies to a month of the forecast, next month to 12 months ahead, an add with matches: its matched line by month; any of those months is built like next month from them, decision 0260) and skips (FLOW-1195: an object by month, YYYY-MM, next month to 12 months ahead, of the forecast item keys taken out of that month alone, the moved_out ones in item_key order; a month with none has no key, and a month's forecast leaves those items out). Recipe: per project, its charges from get_expected_months (months 2, no project_id) with that project_id (a loan payment left out), its open loans' interest and escrow for the month, one six-month average per expense category no charge or loan fills, then its edits; the general costs the same way from the charges and loans with no project or under overhead_project_id, general[] and the overhead project's edits; sum the parts. Profit terms in the company currency; Home and Projects show it in cash terms, each loan's principal due next month added.", {
      today: { type: "string", pattern: "^\\d{4}-\\d{2}-\\d{2}$" },
    }),
    toolSpec("get_expected_months", "Expected income and expense per month from recurring suppliers and customers (median monthly net), for this month and the next ones. months is 1 to 13 (default 3; 13 is this month and the forecast's 12 months ahead, decision 0260); recurring[] lists every charge whatever months is. This month (open: true) counts only the recurring ones not seen yet this month. project_id limits it to parties whose usual project is that one. Output: today, project_id, months[] (month YYYY-MM, open, by_currency[] with currency, income_minor, expense_minor; expenses are negative) and recurring[] (direction, party_id, name, currency, typical_amount_minor, typical_day, months_seen, seen_this_month, project_id, category_id, source: auto or user, pace, next_due_month, pays_loan, handover). handover (FLOW-1037) is null, or, for a charge due this month with no line yet, a line that seems to be its payment under another party (party_id, party_name, transaction_id, doc_date, amount_minor): a posted line (a split line by its parts) this month, up to today, with the charge's project, direction and currency, within 2% of its usual amount, from a party with no earlier line or part on that project (a loan moved to a new servicer). Until the user answers with answer_recurring_handover, this month leaves such a charge out (its payment is already in the cash). A party counts in its due months only, every pace months from its next due month. A projection from past months, not booked lines.", {
      months: { type: "integer", minimum: 1, maximum: 13 },
      project_id: { type: "string" },
    }),
    toolSpec("get_recurring_changes", "Recurring suppliers and customers whose lines this month so far differ from their usual amount by 20% or more, either way, less what the token's user dismissed in the app. Each has direction, party_id, party_name, supplier_id and supplier_name (null for income), currency, amount_minor (this month's net so far, negative for expenses), typical_amount_minor, change_percent (signed, rounded: 38 is 38% more than usual), changed, typical_day, transaction_id (the month's latest line), project_id, project_name, category_id, category_name, source (auto or user), pace and alert_key. Largest change first. With project_id, each party is measured on that project's own share of its lines (a split line counts for its parts on the project): amounts, percent and transaction_id are the project's; an unknown project is refused.", {
      project_id: { type: "string" },
    }),
    toolSpec("get_line_recurring", "Whether a line's supplier or customer counts as recurring: transaction_id, party (direction, id, name, currency; null when the line has neither), recurring (what counts), override (the owner's switch that applies to the line's charge, from set_line_recurring, or null when the rule decides), detected (what the rule alone says), typical_day and typical_amount_minor (null when not recurring), pace (what counts), pace_override (set_line_pace), detected_pace, next_due_month (YYYY-MM), typical_amount_source (owner: set with set_line_usual_amount; computed: the median of its months; null when not recurring) and owner_amount_minor (the owner's usual amount on the charge, positive, or null). A party whose lines go to several projects has one charge per project, and the line reads its own. A split line counts only its parts: the part in its own project and category (else its largest counted part); kept-out parts never count, and a part for another project counts for that project's charge.", {
      transaction_id: { type: "string" },
    }),
    toolSpec("get_line_charges", "A line's charges from the same supplier (expense) or customer (income) in its currency and its context (the same loan when it pays one, else the same project and category), as the app's \"לעומת הרגיל\" sheet shows them: transaction_id, party (direction, id, name, currency; null when the line has neither), month (YYYY-MM, the line's), month_amount_minor (the context's total that month), typical_amount_minor (the recurring charge's usual amount, the owner's when set, when every line of the line's project is in this context, else the median of its earlier complete months, at least 2 of the last 6; null otherwise), typical_source (recurring or earlier_months), change_percent (signed, rounded, by size: 92 is 92% more than usual), others (its other charges in the last 24 months), months[] (the 6 months up to the line's, oldest first: month, amount_minor) and charges[] (the 12 newest posted: id, doc_date, amount_minor). A split line counts only its own part in the context, never the whole line. Expenses are negative.", {
      transaction_id: { type: "string" },
    }),
    toolSpec("get_recurring_this_month", "Every recurring supplier and customer seen this month (the app's הגיעו החודש), as get_recurring_changes rows without the 20% filter or the dismissals: direction, party_id, party_name, currency, amount_minor, typical_amount_minor, change_percent, changed (true at 20% or more either way), typical_day, transaction_id, project and category, source and pace. Expenses first, then by name.", {}),
    toolSpec("get_recurring_schedule", "Every recurring supplier and customer of the company with its state this month (the app's קבועים list): arrived (seen this month), late (past its expected day, as get_missing_bills), soon (due this month, not yet late) or later (its next month is after this one). Rows: direction, party_id, party_name, currency, state, typical_amount_minor (expenses negative), typical_amount_source (owner: set with set_line_usual_amount; computed), amount_minor (this month's lines, only when arrived; a split line counts only the charge's own part), typical_day, pace (month, 2months, quarter or year), next_due_month (YYYY-MM), expected_by, project and category. Order: arrived, late, soon, later; expenses before income; then by day. A supplier or customer whose lines go to several projects has one row per project (project_id), each with its own usual amount and state.", {}),
    toolSpec("list_recurring_amount_changes", "Recurring charges whose payment this month differs from their usual amount by more than 1% or 5 units of the currency, whichever is larger (FLOW-1436; get_recurring_changes waits for 20%), past a charge's first month, less what the token's user dismissed in the app. For the user to decide whether the usual amount changed (an escrow analysis, a rate reset, a price rise) or this month was a one-off. A payment split to a loan counts for that loan's charge (the loan's payee: its first, or one the owner marked recurring or moved the loan to) whatever payee name the bank gave it. Each change: direction, party_id, party_name, currency, project_id, project_name, transaction_id (the month's latest line), doc_date, amount_minor (this month's net so far, negative for expenses), typical_amount_minor, typical_amount_source (owner or computed), difference_minor (signed: positive is more than usual), change_percent, suggested_usual_minor (this month's amount, unsigned), line_count, and for a loan payment loan_id, loan_name, components[] (part: interest, principal, escrow or fees; amount_minor, previous_minor: the loan's previous payment's part, scheduled_minor) and changed_part: the part whose change is at least 90% of the difference, or null. Largest difference first. Ask the user; to update from this month, set_line_usual_amount with transaction_id and suggested_usual_minor in major units (a loan's escrow from a date is the loan's own setting). A one-off needs no write: next month is measured against the usual amount again. Any member reads it.", {}),
    toolSpec("list_unpaid", "Open invoices imported from SUMIT before it was removed (an amount still open after linked receipts and credit notes), oldest first, as the Unpaid screen lists them: customer invoices (direction income, positive) and supplier invoices (direction expense, negative). Each has id (the transaction id), description, doc_date, currency, direction, project_name, customer_name, open_gross_minor, open_net_minor, and marked_paid_at (always null: a document marked paid with set_invoice_paid leaves the list), and document_url: the SUMIT document link on pay.sumit.co.il (null until a sync reads it), days_open (days since doc_date), and match: the Mercury deposit that matches it (same gross amount and customer, dated on or after the invoice, not linked or dismissed for it), or null: transaction_id, date, account_name, raw_description and amount_minor (null when none; link_invoice_payment links it, dismiss_invoice_match says it is not the payment). A marked one leaves the list, and clearing its mark (set_invoice_paid paid false) lists it again; a linked one leaves the list. totals[] per currency and direction: open_gross_minor sums the rows, marked_gross_minor is always 0. overview: issued_since (the 1st of last month), billed_minor (income invoices issued since, in minor units), open_minor (their open amount not marked), paid_minor (billed less open) and last_sync_at (null since SUMIT was removed). Not returned: a due date and the SUMIT document number.", {}),
    toolSpec("get_setup_suggestions", "Suggestions for the first-time setup, from the company's bank lines (FLOW-514). projects: project names found in the bank lines; empty until a bank source is chosen. lenders: recurring suppliers the company pays in its own currency in at least three months, with no loan of the same name yet. Each has name, monthly_agorot (positive minor units of the company's currency, the usual amount), and since (the date of its first line). Suggestions only: ask the owner first, and do not create a loan or a project from them without the owner's word.", {}),
    toolSpec("list_team", "The company's team: members (the owner first, then editors and viewers, each with user_id, name from their Google profile or else the email, email, role owner, editor or viewer, and you for the token's own user), role (this user's), can_manage (true for the owner), and for the owner the pending invites (id, email, role, created_at).", {}),
    toolSpec("list_bank_connections", "The company's Mercury bank connections, as Settings › חיבורים › Mercury shows them (one per organisation's key, slots 1 to 9). connections[] by slot: id (the connection, the undo id of set_bank_accounts and answer_bank_account), slot, provider (mercury), org_label (the organisation's name in Mercury, null until a sync reads it), connected (false once the key stopped working: reconnect in the app), accounts_chosen (false until the owner picks the accounts; nothing syncs before), import_from (start, or the day the connection imports from; null before the choice), last_sync_at, last_error, syncing, accounts[] (id, name, last4, kind: checking, savings, credit, treasury or other, balance_minor (cents, null when Mercury sent none), synced, skipped (left out by the owner), new (Mercury reported it since the choice, neither synced nor left out: the app asks לסנכרן אותו ל־Flow?; answer_bank_account answers), import_from (start or the day a synced account imports from; null when not synced)) and new_account_ids. Any member reads it; only the owner changes it. Connecting a key is done in the app.", {}),
    toolSpec("list_transfer_matches", "Suggested transfers between two of the company's Mercury connections (decision 0205), as Home's העברות לבדיקה screen lists them, but every pair however old (the screen and Home's count show only pairs whose two lines are dated within the last 90 days), so the backlog can be worked through. Between two organisations Mercury may name a recipient instead of the other account, so one transfer comes in as two lines: money out on one connection and money in on the other. Flow pairs a posted money-out line and a posted money-in line, each on a synced account of a different connection, of the same amount and currency, dated within 3 days, both still counted in the profit (not already a transfer, loan part or kept out), not split, a loan payment or an invoice's linked deposit, and not a pair someone rejected; each line is in one suggestion at most, the closest dates first, then a name hint. Nothing for a company with fewer than two chosen connections. matches[] (up to 100): out and in, each with transaction_id, doc_date, amount_minor (unsigned minor units), currency, description, party (supplier or customer), slot, org_label (the organisation), account_name and account_last4; day_diff (days between) and name_hint (one side's payee names the other organisation). The user decides: confirm_transfer_match or dismiss_transfer_match. Any member reads it.", {}),
    toolSpec("list_accounts", "The company's chart of accounts for the ledger (decision 0208): accounts[] with id (the account_id book_line takes), name, type (income, expense, asset, liability or equity), category_id (null for a system or company account), system and is_system (one of the 12 system accounts, locked), archived, description, balances (the account's balance per currency on the books, debit positive) and categories (the categories bound to it), is_bank (the one bank account every booking hits), excluded_from_pnl, loan_part, hidden, bookable (what book_line takes: the bank, every category account, and every open asset, liability or equity account except Suspense and VAT control, the company's own included) and posts_to (on a kept-out category's account, decision 0210: the balance-sheet account its legs land on; null otherwise). A category's account reads the category's live name, kind and P&L flag. System accounts (Bank/Clearing, Loan principal, Escrow, Owner capital, Security deposit held, Transfers in transit, Property, Suspense, VAT control, Uncategorized income and expense) come first. Archived company accounts are hidden unless include_archived is true. Any member reads it.", { include_archived: { type: "boolean" } }),
    ...LEDGER_READ_SPECS,
    toolSpec("get_line_legs", "One line's ledger legs (decision 0208), to verify a book_line booking or read how any line resolves: transaction_id, direction, line_status, currency, amount_gross, vat_amount, journal_entry ({ reference, version } on a journal entry, else null; version is update_journal_entry's expected_version), legs[] (ordinal, account_id, account_name, account_type, category_id and category_name (the category the person sees, also on a kept-out leg that sits on a balance-sheet account), is_bank, project_id, amount_minor: SIGNED, debit positive, credit negative; an income or expense leg counts as -amount_minor in the P&L) and balanced (the legs sum to 0). These are the legs on the books. A split's parts or a loan payment's parts are legs too; when they no longer fit the line (the amount changed, or the loan payment is flagged for review), they are kept off the books and listed in draft_parts[] (category_id, category_name, project_id, loan_id, part, needs_review, amount_minor), and the line's legs post it whole from its own category. A pending line has no legs on the books. Another company's or an unknown line is not_found. Any member reads it.", {
      transaction_id: { type: "string" },
    }),
    ...THREAD_READ_SPECS,
  ];
}

function syncStatusSpec() {
  return toolSpec("get_sync_status", "State of a sync_bank job: running, done, or failed. job_id is from sync_bank. When done it has added, duplicates (lines already stored, skipped), removed, and newest_date, and complete: false when the pull did not read everything (its page cap, or one of several bank connections failed; sync again for the rest). When failed it has error { code, message }, and reason on unavailable/retry: busy (a sync ran a moment ago or is running), rate_limited (the bank asked to wait, until retry_at when given), or unknown (the job never reported; lines may have come in).", {
    job_id: { type: "string" },
  });
}

/** get_sync_status is allowed with read or write scope. Other tools need their own scope. */
export function scopeAllows(name: string, scope: string[]): boolean {
  if (name === SYNC_STATUS_TOOL) return scope.includes("read") || scope.includes("write");
  if ((WRITE_TOOL_NAMES as readonly string[]).includes(name)) return scope.includes("write");
  if ((READ_TOOL_NAMES as readonly string[]).includes(name)) return scope.includes("read");
  return false;
}

const SHARES_SPEC = {
  type: "array",
  items: {
    type: "object",
    properties: {
      project_id: { type: "string" },
      share: { type: "integer" },
      amount_minor: { type: "integer" },
    },
    required: ["project_id"],
    additionalProperties: false,
  },
};

const LINE_PARTS_SPEC = {
  type: "array",
  items: {
    type: "object",
    properties: {
      category_id: { type: "string" },
      project_id: { type: ["string", "null"] },
      amount_minor: { type: "integer" },
      percent: { type: "number" },
      rest: { type: "boolean", enum: [true] },
      gross_up: { type: "boolean" },
      effect: { type: "string", enum: ["contra", "normal"] },
      memo: { type: ["string", "null"], minLength: 1, maxLength: 200 },
    },
    additionalProperties: false,
  },
};

function writeTools() {
  return [
    toolSpec("assign_expense", "Assign one expense or income line to a project and category. An open review is closed. A line needs a project unless its category is an income category kept out of the P&L; then project_id can be left out or null. The category kind decides the P&L side, so an outflow under an income category is a reversal (negative income) and an inflow under an expense category is a reversal (negative expense). An income-kind category needs a project, also on an outflow. A line shared across projects is refused (shared costs are split, not assigned to one project) unless unshare is true (FLOW-150, decision 0229): then its shares go and the whole line goes to project_id (required), under category_id or, left out, the line's own category; only that line moves, never the other lines of the same supplier or charge. A shared line split by category is refused (line has a split by category; use split_line). On a line that is not shared, unshare changes nothing. Returns undo_kind reassign and unshared true; undo puts the shares and the shared role back.", {
      idempotency_key: { type: "string" },
      transaction_id: { type: "string" },
      project_id: { type: ["string", "null"] },
      category_id: { type: "string" },
      remember: { type: "boolean" },
      unshare: { type: "boolean" },
    }, true),
    toolSpec("assign_expense_split", "Split one expense across projects. Each share is a whole percent (share; shares sum to 100) or an exact amount in cents (amount_minor; all shares then give amount_minor and sum to the line exactly: parts must sum to the line, parts exceed the line). Optional category_id sets the category like assign_expense.", {
      idempotency_key: { type: "string" },
      transaction_id: { type: "string" },
      category_id: { type: "string" },
      shares: SHARES_SPEC,
    }, true),
    toolSpec("assign_expenses", "Assign up to 200 expenses in one write. Partial success is allowed. A row with shares[] splits that expense like assign_expense_split. A row with only transaction_id and parts[] runs split_line on that line (same parts; parts [] clears the split); its undo_kind is line_split. remember needs project_id on the same row. unshare (with project_id; not with shares or parts) moves a shared line to that one project as assign_expense does, category_id then optional. undo_batch with the returned batch_key undoes the rows that succeeded.", {
      idempotency_key: { type: "string" },
      items: {
        type: "array",
        items: {
          type: "object",
          properties: {
            transaction_id: { type: "string" },
            project_id: { type: "string" },
            category_id: { type: "string" },
            remember: { type: "boolean" },
            unshare: { type: "boolean" },
            shares: SHARES_SPEC,
            parts: LINE_PARTS_SPEC,
          },
          required: ["transaction_id"],
          additionalProperties: false,
        },
      },
    }, true),
    toolSpec("set_expense_category", "Set one expense category. Shares stay. An open review is closed. A category of the other kind is a reversal: an outflow under an income category is negative income, an inflow under an expense category is negative expense.", {
      idempotency_key: { type: "string" },
      transaction_id: { type: "string" },
      category_id: { type: "string" },
    }, true),
    ...LEDGER_WRITE_SPECS,
    toolSpec("book_line", "Book a P&L line from a balanced set of ledger legs (decision 0208; owner or editor). This is the general ledger booking primitive: each leg carries a SIGNED amount_minor (debit positive, credit negative), and the legs must sum to 0 — exactly one of them hits the bank account (the statement movement = the signed line total), the rest land on the caller's own category accounts, of EITHER kind, or on balance-sheet accounts (decision 0210; asset, liability or equity, a system one or the company's own, not archived). Account ids come from list_accounts (bookable true). A balance-sheet leg stays out of profit: it becomes a part in a kept-out category, so the P&L is what split_line with that category gives. A leg on a kept-out category's account uses that category and lands on its posts_to account; a leg on Loan principal, Escrow, Owner capital, Security deposit held, Transfers in transit or Property needs exactly one kept-out category of the leg's side that posts there (a debit an expense category, a credit an income category); with two or more it is refused, so book it on the category's own account (posts_to shows where that lands), e.g. a purchase price on the Property purchase price account; with none one is made (העברות for Transfers in transit, else a hidden '<account> · ledger' category; book on the system account itself, not that category's). Loan principal and escrow legs do not move a tracked loan's balance: for a payment of a loan Flow tracks use attach_loan_payment. legs is [{ account_id, amount_minor, project_id? }]; direction is income or expense and must match the bank leg's sign (a deposit is income, a payment expense). Each category leg becomes a split part by its sign against the bank leg: OPPOSITE sign counts toward the line, a normal part (on a payment: an expense debit is a cost, an income debit an income reversal, which needs a project); the SAME sign as the bank leg nets against it, a gross_up part, which needs a project (on a payment: an expense credit is a contra entry reducing that category, an income credit an income item; the mirror on a deposit). Legs on one account and project with the same sign are added together; a normal and a gross_up part may share a category and project. Without transaction_id: a NEW manual line; doc_date (YYYY-MM-DD), currency (3 letters) and description (1 to 120 characters) are required; one category leg makes a whole line of the line's own kind (else category kind must match the direction), more make a split; project_id is the default project of a category leg with none. Returns id, direction and undo_kind book_line (undo removes the booked line while it is still the one booked). With transaction_id (FLOW-950): books the caller's EXISTING posted line, e.g. a bank line from a sync, instead of creating one; leave doc_date, currency and description out (the line keeps its own); the bank leg must equal the line's amount exactly; it needs at least two category parts (one leg: use assign_expense) and writes the split exactly as split_line would, refusing a line with VAT (a later phase), a line kept out of the P&L, a loan split or an open review with split_line's messages; a category leg with no project takes project_id, else a normal part stays on the line's project and a gross_up part takes the line's project (legs merge by the project as sent). Returns id, transaction_id, parts, write_id and undo_kind line_split (undo restores the parts before). Either way the server checks that the derived legs project back to the request and refuses rather than mis-books; verify with get_line_legs. A refusal of the arguments is validation with detail (for example legs: legs must balance to 0). Refused: a VAT leg (a later phase), Suspense and the Uncategorized accounts, more than one bank leg, and a kept-out leg on an existing line switched into the P&L by set_line_pnl. Legs carry no currency: a booking is in the line's one currency.", {
      idempotency_key: { type: "string" },
      doc_date: { type: "string" },
      direction: { type: "string", enum: ["income", "expense"] },
      currency: { type: "string" },
      description: { type: "string" },
      legs: {
        type: "array",
        items: {
          type: "object",
          properties: {
            account_id: { type: "string" },
            amount_minor: { type: "integer" },
            project_id: { type: ["string", "null"] },
          },
          required: ["account_id", "amount_minor"],
          additionalProperties: false,
        },
      },
      project_id: { type: ["string", "null"] },
      transaction_id: { type: "string" },
    }, true),
    toolSpec("create_manual_entry", "Add a cash or cheque line with no bank document (FLOW-369; owner or editor). direction is income or expense; amount_minor is whole minor units above zero; doc_date is YYYY-MM-DD; payee (2 to 120 characters) is who the money went to or came from; category_id is required, of the same direction; project_id is optional (null files the line as overhead); method is cash or cheque, and a cheque needs cheque_number (1 to 20 letters, digits or hyphens). Returns id, direction, amount_minor, doc_date and undo_kind (manual_entry: undo deletes the line while it still has this project, category, amount and date).", {
      idempotency_key: { type: "string" },
      direction: { type: "string", enum: ["income", "expense"] },
      amount_minor: { type: "integer", minimum: 1 },
      doc_date: { type: "string" },
      payee: { type: "string" },
      project_id: { type: ["string", "null"] },
      category_id: { type: "string" },
      method: { type: "string", enum: ["cash", "cheque"] },
      cheque_number: { type: ["string", "null"] },
    }, true),
    toolSpec("attach_document", "Attach a document to an existing line without making a line (FLOW-369; owner or editor). document is { name (up to 200 characters), mime (image/jpeg, image/png, image/webp, image/heic or application/pdf), bytes (1 to 26214400), sha256 (64 hex characters) }. The file is not stored and not read: this keeps its metadata. The same sha256 twice is refused (document already attached); at most 10 documents a line. Returns id, documents (the count on the line) and undo_kind (document_attach: undo puts the list back while it is the one this write made).", {
      idempotency_key: { type: "string" },
      transaction_id: { type: "string" },
      document: {
        type: "object",
        properties: {
          name: { type: "string" },
          mime: { type: "string", enum: ["image/jpeg", "image/png", "image/webp", "image/heic", "application/pdf"] },
          bytes: { type: "integer", minimum: 1, maximum: 26214400 },
          sha256: { type: "string" },
        },
        required: ["name", "mime", "bytes", "sha256"],
        additionalProperties: false,
      },
    }, true),
    toolSpec("create_project", "Create a project in the owner's company (FLOW-445). type (optional, up to 40 characters, free text, e.g. flip or rental) and budget_minor (optional, whole minor units of the company currency, or null for no budget; the project's budget, over which its page warns) are set when given. Returns id and undo_kind (project: undo deletes it while it is empty).", {
      idempotency_key: { type: "string" },
      name: { type: "string" },
      status: { type: "string", enum: ["active", "finished"] },
      type: { type: "string" },
      budget_minor: { type: ["integer", "null"], minimum: 0 },
    }, true),
    toolSpec("update_project", "Change a project's name, type, budget or status (FLOW-445; owner or editor). id is the project id; send only the fields to change: name (2 to 120 characters), type (up to 40 characters; null clears it), budget_minor (whole minor units; null clears the budget), status (active or finished; finished sets its finish day, active clears it). At least one field. Returns id, name, type, budget_minor, status and undo_kind (project_update: undo puts the before values back while the project still holds this write's values, else conflict). A project of another company is not_found.", {
      idempotency_key: { type: "string" },
      id: { type: "string" },
      name: { type: "string" },
      type: { type: ["string", "null"] },
      budget_minor: { type: ["integer", "null"], minimum: 0 },
      status: { type: "string", enum: ["active", "finished"] },
    }, true),
    toolSpec("set_forecast_item", "Change one item of the month-end forecast (FLOW-141; owner or editor). Changes the forecast only, never the invoice, the bill or the recurring charge. month is YYYY-MM (this month or later; a past month is refused: month ended). item_key is the item's key from get_forecast. Send only the fields to change: amount_minor (whole minor units, unsigned; null goes back to the usual amount), due_on (yyyy-mm-dd, the day it is expected; null clears it), moved_out (true moves it to next month, false brings it back), or reset (true alone: the item goes back to Flow's number). Returns month, item_key, amount_minor, due_on, moved_out, id and undo_kind (forecast_item: undo puts the item back to what it was, a conflict once it changed again). Idempotency key and write rate limit apply.", {
      idempotency_key: { type: "string" },
      month: { type: "string" },
      item_key: { type: "string" },
      amount_minor: { type: ["integer", "null"], minimum: 0 },
      due_on: { type: ["string", "null"] },
      moved_out: { type: ["boolean", "null"] },
      reset: { type: "boolean" },
    }, true),
    toolSpec("reset_forecast", "Put back every item of one month's forecast to Flow's numbers (איפוס, FLOW-141; owner or editor). month is YYYY-MM (this month or later). Returns month, removed (how many items had a change) and id and undo_kind (forecast_reset: undo puts the month's changes back, a conflict when one was set since).", {
      idempotency_key: { type: "string" },
      month: { type: "string" },
    }, true),
    toolSpec("set_project_forecast_edit", "Change a row of a project's next-month forecast, or add a line to it (owner or editor). Changes the forecast only, never a recurring charge, a line or a category. project_id; month is YYYY-MM (this month or later; a past month is refused: month ended). Send row_key (from get_project_forecast_edits' keys: rec:<direction>:<party_id>, avg:<category_id>, avg:none or add:<id>) to change that row, or category_id (and optionally direction, default the category's kind) to add a line, of a category that is not hidden, not kept out of the profit and not the loan principal. amount_minor is whole minor units, unsigned (the row keeps its sign). pace: once (default, that month only), month, 2months, quarter or year from that month. A second change of the same row and month replaces the first. row_key add:<id> in the month that line starts edits the line itself, its amount and its pace (so it can repeat, decision 0243); in a later month it is a change of that month. Returns id, project_id, month, edit and undo_kind (project_forecast: undo puts the forecast back, a conflict once the edit changed again). Idempotency key and write rate limit apply.", {
      idempotency_key: { type: "string" },
      project_id: { type: "string" },
      month: { type: "string" },
      row_key: { type: "string" },
      category_id: { type: "string" },
      direction: { type: "string", enum: ["income", "expense"] },
      amount_minor: { type: "integer", minimum: 0 },
      pace: { type: "string", enum: ["once", "month", "2months", "quarter", "year"] },
    }, true),
    toolSpec("remove_project_forecast_row", "Take one row out of a project's forecast (הסרה מהצפי; owner or editor; decisions 0239, 0268). project_id, month (YYYY-MM, this month or later), row_key and pace: month (default) takes it out from that month on, until it is restored; once takes it out of that month only, and the months after still expect it. A line added for that month (add:<id>) is deleted outright when removed from it on, or when it was for that month only; removed once, a line on a pace stays for the months after. A row already out of the month stays out; one out of the month only and removed again from it on is out from it on. Returns id, edit (null when a line was deleted) and undo_kind (project_forecast).", {
      idempotency_key: { type: "string" },
      project_id: { type: "string" },
      month: { type: "string" },
      row_key: { type: "string" },
      pace: { type: "string", enum: ["once", "month"] },
    }, true),
    toolSpec("restore_project_forecast_row", "Bring a removed row back into a project's forecast, from that month on (החזרה; owner or editor). project_id, month and row_key. Returns id, removed (how many removals went) and undo_kind (project_forecast).", {
      idempotency_key: { type: "string" },
      project_id: { type: "string" },
      month: { type: "string" },
      row_key: { type: "string" },
    }, true),
    toolSpec("reset_project_forecast", "Go back to Flow's forecast for a project (חזרה לצפי של Flow; owner or editor): with month (YYYY-MM, this month or later), the edits made for that month go (start_month, its removals included; a paced edit made for an earlier month stays); without it, every edit of the project. Returns id, removed and undo_kind (project_forecast: undo puts them back, a conflict when one was set again since).", {
      idempotency_key: { type: "string" },
      project_id: { type: "string" },
      month: { type: "string" },
    }, true),
    toolSpec("delete_project", "Delete a project that nothing refers to (FLOW-445; owner or editor): no line, split, allocation, loan or supplier default. A project in use is refused (in use). Returns id, name and undo_kind (project_delete: undo puts the project back with the same id).", {
      idempotency_key: { type: "string" },
      id: { type: "string" },
    }, true),
    toolSpec("create_category", "Create a category in the owner's company. parent_id (optional) puts it under a parent category of the same kind, as a sub-category (one level; not a loan category).", {
      idempotency_key: { type: "string" },
      name: { type: "string" },
      kind: { type: "string", enum: ["expense", "income"] },
      parent_id: { type: ["string", "null"] },
    }, true),
    toolSpec("create_projects", "Create up to 100 projects in one write, for a company setup. Partial success is allowed: each row returns ok with its id, or a code; a name that is already taken returns existing_id. undo_batch with the returned batch_key removes the rows that were created.", {
      idempotency_key: { type: "string" },
      items: {
        type: "array",
        items: {
          type: "object",
          properties: {
            name: { type: "string" },
            status: { type: "string", enum: ["active", "finished"] },
          },
          required: ["name"],
          additionalProperties: false,
        },
      },
    }, true),
    toolSpec("create_categories", "Create up to 100 categories in one write, for a company setup. Partial success is allowed: each row returns ok with its id, or a code; a name already taken for that kind returns existing_id. undo_batch with the returned batch_key removes the rows that were created.", {
      idempotency_key: { type: "string" },
      items: {
        type: "array",
        items: {
          type: "object",
          properties: {
            name: { type: "string" },
            kind: { type: "string", enum: ["expense", "income"] },
            parent_id: { type: ["string", "null"] },
          },
          required: ["name", "kind"],
          additionalProperties: false,
        },
      },
    }, true),
    toolSpec("sync_bank", "Start a pull of the latest Mercury bank lines for this company. Returns job_id and state at once; poll get_sync_status with job_id until state is done or failed. The same idempotency_key returns the same job. No undo: it brings Flow in line with the bank, as the scheduled sync does.", {
      idempotency_key: { type: "string" },
    }, true),
    toolSpec("set_bank_accounts", "Choose which accounts of one Mercury connection sync to Flow (owner only), as the app's step 3 and its synced accounts list do. slot from list_bank_connections; account_ids: the accounts that sync, at least one, each listed on that connection; every other listed account is left out and not asked about again. from: where an account added now starts: start (all Mercury keeps) or a day (YYYY-MM-DD, not after today). Left out: the first choice starts at the start, an account added later starts today. Accounts already synced keep their start. An account taken out keeps the lines already imported; new ones stop. Returns id (the connection), slot, account_ids, skipped_account_ids, added (accounts newly synced), import_from (the connection's earliest start, or start) and reread (true when the next sync reads back to the new start; sync_bank brings the lines in now) and undo_kind (bank_accounts: undo with the connection id puts the accounts and starts back, a conflict once they changed again; lines already imported stay). Refusals: forbidden owner only; validation for an account not on the connection, a bad day or a day after today; not_found for a slot with no connection.", {
      idempotency_key: { type: "string" },
      slot: { type: "integer" },
      account_ids: { type: "array", items: { type: "string" } },
      from: { type: ["string", "null"] },
    }, true),
    toolSpec("answer_bank_account", "Answer the app's question on a new Mercury account (ב־Mercury נפתח חשבון חדש… לסנכרן אותו ל־Flow?; owner only). slot and account_id from list_bank_connections (an account with new true). sync true (כן, לסנכרן) syncs it from the connection's own start; false (לא) leaves it out, and it is not asked again. An account that is not new is refused. Returns what set_bank_accounts returns; undo is kind bank_accounts with the connection id.", {
      idempotency_key: { type: "string" },
      slot: { type: "integer" },
      account_id: { type: "string" },
      sync: { type: "boolean" },
    }, true),
    toolSpec("confirm_transfer_match", "Confirm a suggested transfer from list_transfer_matches (owner or editor; זו העברה בין החשבונות שלכם? כן): out_transaction_id is the money-out line, in_transaction_id the money-in line. Both lines become a transfer, as Flow files a transfer to an own account: the category העברות of each line's kind (created as the default one, out of the profit and the cash view, when the company has none), out of the profit (in_pnl false) and out of the cash view (in_cash false); an open review of either line is set aside. Refused (not a transfer pair) unless they are posted Mercury lines, money out then money in, on synced accounts of two different connections, of the same amount and currency, within 3 days; a line already in a confirmed pair is refused (already matched); a split line or a loan payment is refused. Any pair the list gives, however old. Returns out_transaction_id, in_transaction_id, same (true) and undo_kind transfer_match with id (the money-out line): undo gives both lines back what they had (their categories from before, the switches) where nothing changed them since and reopens their reviews, a conflict once the pair was answered again.", {
      idempotency_key: { type: "string" },
      out_transaction_id: { type: "string" },
      in_transaction_id: { type: "string" },
    }, true),
    toolSpec("dismiss_transfer_match", "Reject a suggested transfer from list_transfer_matches (owner or editor; לא, זה צירוף מקרים): the pair is never suggested again and both lines stay as they are (each may still pair with another line). A confirmed pair is taken back first. out_transaction_id is the money-out line, in_transaction_id the money-in line, both Mercury lines of the company. Returns out_transaction_id, in_transaction_id, same (false) and undo_kind transfer_match with id (the money-out line): undo suggests the pair again, a conflict once it was answered again.", {
      idempotency_key: { type: "string" },
      out_transaction_id: { type: "string" },
      in_transaction_id: { type: "string" },
    }, true),
    toolSpec("hide_category", "Hide a category. Undo restores the prior hidden flag. Hiding it again while this user's earlier hide can still be undone keeps that one undo.", {
      idempotency_key: { type: "string" },
      category_id: { type: "string" },
    }, true),
    toolSpec("set_category_pnl", "Count a category in the P&L or keep it out. Undo restores the prior setting. Refused while it would move a figure in a closed period (the books are closed through YYYY-MM-DD: this setting changes them); move the closed date back with set_books_closed_through first.", {
      idempotency_key: { type: "string" },
      category_id: { type: "string" },
      excluded: { type: "boolean" },
    }, true),
    toolSpec("set_overhead_project", "Mark one project as the company's overhead project, so cost filed to it counts as overhead, not direct. project_id null clears it. Undo is kind overhead_project with the company id. Refused while it would move a figure in a closed period (the books are closed through YYYY-MM-DD: this setting changes them); move the closed date back with set_books_closed_through first.", {
      idempotency_key: { type: "string" },
      project_id: { type: ["string", "null"] },
    }, true),
    toolSpec("rename_company", "Rename this company. 2 to 100 characters (code points) after trimming, with no control character. Undo restores the prior name.", {
      idempotency_key: { type: "string" },
      name: { type: "string" },
    }, true),
    toolSpec("remove_member", "Remove a member from this company (owner only); they lose access at once. member_id is the member's user_id from list_team; the owner is not a member. Returns user_id, prior_role and undo_kind; undo is kind member_remove with the user id and adds them back with that role.", {
      idempotency_key: { type: "string" },
      member_id: { type: "string" },
    }, true),
    toolSpec("add_loan", "Create a loan with a computed level payment unless payment is set. project_id (optional) files the loan under a project of this company; another company's project is refused. kind (default amortizing): interest_only needs interest_only_months (1 to term_months; those months pay interest only, then it amortizes over the months left, and when they equal the term the principal is due in the last month); balloon needs amortization_months (term_months to 600; the payment is the annuity over them and the rest is due at the term); demand takes no term_months, payment or escrow (interest accrues daily on actual/365 between payments; a 0% rate is allowed).", {
      idempotency_key: { type: "string" },
      name: { type: "string" },
      principal: { type: "string" },
      annual_rate_percent: { type: "number" },
      term_months: { type: "integer" },
      start_date: { type: "string" },
      payment: { type: "string" },
      escrow: { type: "string" },
      currency: { type: "string" },
      project_id: { type: "string" },
      kind: { type: "string", enum: ["amortizing", "interest_only", "balloon", "demand"] },
      interest_only_months: { type: "integer" },
      amortization_months: { type: "integer" },
    }, true),
    toolSpec("update_loan", "Patch loan terms. Currency cannot change. project_id files the loan under a project; null clears it; leaving it out keeps it. Payments already attached stay on the project they were filed under. status paid_off or closed needs closed_on (YYYY-MM-DD); a closed loan takes only payments dated on or before it, and closing before a payment already attached is refused (payments after closed_on). status open reopens the loan and clears closed_on. A loan that is not open returns balance_left, the principal Flow never saw paid. interest_category_id, escrow_category_id and principal_category_id file that part of later attached payments under a category of this company (null goes back to the default): interest and escrow take any expense category, counted in the P&L or kept out (a kept-out one keeps that part out of profit, such as a hard-money loan's interest carried as a project cost), principal needs one kept out, and a built-in loan category takes only its own part (category does not fit the loan part). fees_category_id files the fees part of later payments when the attach names none: any expense category, counted in the P&L or kept out, that is not a built-in loan category, or the built-in interest one (category does not fit the loan part); null clears it, and there is no default. Payments already attached keep their categories. kind changes the loan's kind (interest_only needs interest_only_months, balloon amortization_months; demand clears the term, payment and escrow; another kind from demand needs term_months and payment); interest_only_months and amortization_months alone change that field. Undo restores the previous project, status, closed_on, categories and kind.", {
      idempotency_key: { type: "string" },
      loan_id: { type: "string" },
      name: { type: "string" },
      principal: { type: "string" },
      annual_rate_percent: { type: "number" },
      term_months: { type: "integer" },
      start_date: { type: "string" },
      payment: { type: "string" },
      escrow: { type: "string" },
      project_id: { type: ["string", "null"] },
      status: { type: "string", enum: ["open", "paid_off", "closed"] },
      closed_on: { type: ["string", "null"] },
      interest_category_id: { type: ["string", "null"] },
      escrow_category_id: { type: ["string", "null"] },
      principal_category_id: { type: ["string", "null"] },
      fees_category_id: { type: ["string", "null"] },
      kind: { type: "string", enum: ["amortizing", "interest_only", "balloon", "demand"] },
      interest_only_months: { type: "integer" },
      amortization_months: { type: "integer" },
    }, true),
    toolSpec("attach_loan_payment", "Split one expense line across interest, escrow, and principal, plus an optional fees part. interest_category_id, escrow_category_id and principal_category_id (optional) file that part of this payment under a category of the company's that fits it (interest and escrow: any expense category, in or out of the P&L; principal: an expense category kept out; a built-in loan category takes only its own part; else category does not fit the loan part). A part with none goes under the loan's category switch in force on the line's date (set_loan_category_from), else the loan's own category for that part, else the default. Fees have no default: they go under this call's fees_category_id (allowed only with fees), else the loan's fees_category_id, else the attach is refused (fees category required). A fees category is any expense category, in or out of the P&L, that is not a built-in loan category or is the built-in interest one (category does not fit the loan part; category not found for another company's). By default the parts follow the schedule row for the line's date: principal takes what is left over, and a shortfall comes out of principal, then escrow, then interest. installments (1 to 12) makes the payment cover that many schedule rows from the first one not yet paid (the first row whose scheduled interest plus principal through it is more than the interest plus principal already attached, pending lines included), using their sums (not enough schedule rows when they run past the schedule). A demand loan has no rows: interest is the balance times the rate for the days since the last attached payment (or the start), on actual/365, rounded half to even, plus interest earlier payments left unpaid (carried, simple interest), and the rest is principal; installments are refused (a demand loan has no schedule rows), and so are a line dated before the loan start (payment before the loan start) and one dated before a payment already attached (a later payment is already attached; a replay of the same attach is not refused). fees (an amount above zero) comes off the line first, then the rest splits as usual (fees exceed the line when the line is smaller). parts {interest, escrow, principal, fees?} gives the exact amounts, used as given; they must add up to the line exactly (parts don't add up), fees must be above zero, and parts cannot be combined with installments or fees. Amounts take at most two decimals. The schedule figures are still kept for comparison (0 when no row fits the date). Principal above the loan balance is refused (loan balance exceeded). The response lists each part, the fees part too when there is one. When the loan has a project and the line has no project, no shares and no role, the line is filed as a direct cost on that project, so interest and escrow count there and principal is kept out of the P&L (project_inherited true). Otherwise the line is left as it is and project_inherited_reason says why (a guessed category is not filed: confirm it with assign_expense; if filing fails the parts stay attached and the reason is project not set). A paid-off or closed loan takes only lines dated on or before its closed_on (loan closed). Undo of loan_split restores the line's previous project when nobody changed it since.", {
      idempotency_key: { type: "string" },
      transaction_id: { type: "string" },
      loan_id: { type: "string" },
      installments: { type: "integer" },
      fees: { type: "string" },
      parts: {
        type: "object",
        properties: {
          interest: { type: "string" },
          escrow: { type: "string" },
          principal: { type: "string" },
          fees: { type: "string" },
        },
        required: ["interest", "escrow", "principal"],
        additionalProperties: false,
      },
      fees_category_id: { type: "string" },
      interest_category_id: { type: "string" },
      escrow_category_id: { type: "string" },
      principal_category_id: { type: "string" },
    }, true),
    toolSpec("set_loan_rate", "Set a loan's rate from effective_date (YYYY-MM-DD) on: annual_rate_percent (0 to 100, up to 4 decimals) is the nominal rate, entered by hand when an index such as prime changes; null removes that date's rate row (rate not found when there is none). A date before the loan's start_date is refused (rate before the loan start). The rate in force on a schedule row's date, or on each day of a demand loan's interest, is the latest row on or before it, else the loan's own rate. A change recasts the payment over the months left; payments already attached keep their parts. Returns the rate row id; undo is kind loan_rate with that id and puts the row back as it was.", {
      idempotency_key: { type: "string" },
      loan_id: { type: "string" },
      effective_date: { type: "string" },
      annual_rate_percent: { type: ["number", "string", "null"] },
    }, true),
    toolSpec("set_loan_index", "Link a loan's rate to an index (FLOW-137): rate_index il_prime (the Bank of Israel prime rate) and margin_percent, the loan's margin over it (-100 to 100, up to 4 decimals; 0.75 for prime + 0.75%). Both null unlink the loan. Linking writes no rate by itself: set_index_rate does, from a date. Returns loan_id, rate_index, rate_margin_ppm, previous (the link before) and undo_kind; undo is kind loan_index with the loan id, a conflict once the link changed again. list_loans shows rate_index and rate_margin_ppm.", {
      idempotency_key: { type: "string" },
      loan_id: { type: "string" },
      rate_index: { type: ["string", "null"], enum: ["il_prime", null] },
      margin_percent: { type: ["number", "string", "null"] },
    }, true),
    toolSpec("set_loan_refinance", "Name the loan that replaced this one in a refinance (FLOW-962, decision 0214): new_loan_id is another loan of the company (list_loans), null clears the link. It does not close the loan: update_loan with status closed and closed_on does. Deleting the new loan clears the link. Refused when either loan is not found (loan not found); the loan itself, a loan still open (close it first with update_loan) and a loan that already names this one are validation. update_loan with status open clears the link. Returns loan_id, refinanced_into_id, previous (the link before) and undo_kind; undo is kind loan_refinance with the loan id, a conflict once the link changed again. list_loans shows refinanced_into_id.", {
      idempotency_key: { type: "string" },
      loan_id: { type: "string" },
      new_loan_id: { type: ["string", "null"] },
    }, true),
    toolSpec("set_index_rate", "Record a new index rate from effective_date (YYYY-MM-DD) on, for example when the Bank of Israel moves prime: every loan linked to rate_index (set_loan_index) gets a rate row on that date at annual_rate_percent (0 to 100, up to 4 decimals) plus its margin, kept between 0% and 100%, as set_loan_rate would write it (a row already on that date is replaced). A loan that starts after the date, or was paid off or closed before it, is skipped and listed in skipped. Refused when no loan is linked (no loan linked to this index) or every linked loan is skipped (no linked loan is open on this date). Returns id (the write), loans (loan_id, name, rate_id, annual_rate_ppm, previous_rate_ppm), skipped and undo_kind; undo is kind index_rate with that id and puts every row back as it was, all or nothing: a conflict when any of them changed since.", {
      idempotency_key: { type: "string" },
      rate_index: { type: "string", enum: ["il_prime"] },
      effective_date: { type: "string" },
      annual_rate_percent: { type: ["number", "string"] },
    }, true),
    toolSpec("split_line", "Split one bank line into parts, each with its own category and optional project, and exactly one of: amount_minor (exact cents), percent (of the whole line, above 0 up to 100, at most 4 decimals), or rest: true (whatever the other parts leave; at most one; without category_id it keeps the line's own category). Percent parts are rounded together so they hit the line to the cent; a rest with nothing left is dropped. Without a rest part the parts must sum to the line. A part without project_id keeps the line's project. A part whose category is the other kind (an expense category on a refund inflow, an income category on an outflow) is a reversal and needs project_id, unless its category is kept out of the P&L and the line is not put back in it. Parts may repeat a category and project (rent and a late fee on one property, two months' rent): each part is its own entry, and the P&L per category and project is the sum of its parts. memo (optional, 1 to 200 characters, trimmed; null is none) is the part's own note, returned on a part by split_line, get_expense (line_split.parts) and undo when it has one. A refusal of the arguments is validation with detail, the rule that failed. gross_up true marks an opposite-sign part that nets against the line, not a reversal: gross loan proceeds (+income) minus a closing cost on a deposit, or a payment with a positive credit. It may now use EITHER category kind; the effect is derived from the category kind vs the line and reported by get_expense: a category of the OPPOSITE kind to the line (an expense category on a deposit, an income category on a payment) is a NORMAL real item of its kind (an expense raises the expense total, an income raises income), and a category of the SAME kind as the line is a CONTRA entry that reduces its own category (an expense category on a payment credits it, an income category on a deposit lowers it), netting it. category_kind_mismatch no longer fires for gross_up. You may pass effect ('contra' or 'normal') for explicitness; it must match the derived value or the call is refused, and it is optional (default derived). A gross_up part must name project_id; in v1 it is an exact amount_minor only (no percent or rest). The signed sum (a gross_up part subtracted) equals the line either way; only the P&L placement changes. Returns the stored parts in cents, each with gross_up, and memo when it has one. parts [] clears the split. When the bank changes a split line's amount, it counts whole and list_review shows it with reason split_mismatch; that review does not block split_line, and new parts or parts [] close it. Undo is kind line_split with the transaction id.", {
      idempotency_key: { type: "string" },
      transaction_id: { type: "string" },
      parts: LINE_PARTS_SPEC,
    }, true),
    toolSpec("set_line_pnl", "Take one line out of the P&L (in_pnl false), count it although its category is kept out (in_pnl true), or follow its category again (in_pnl null). Covers every part of a split line. A loan line is refused. in_pnl true is refused (a reversal part needs a project) while a split part of the other kind in a kept-out category has no project. Returns the line's in_pnl. Undo is kind line_pnl with the transaction id.", {
      idempotency_key: { type: "string" },
      transaction_id: { type: "string" },
      in_pnl: { type: ["boolean", "null"] },
    }, true),
    toolSpec("set_lines_pnl", "set_line_pnl for up to 200 lines in one write. Partial success is allowed. undo_batch with the returned batch_key undoes the rows that succeeded.", {
      idempotency_key: { type: "string" },
      items: {
        type: "array",
        items: {
          type: "object",
          properties: {
            transaction_id: { type: "string" },
            in_pnl: { type: ["boolean", "null"] },
          },
          required: ["transaction_id", "in_pnl"],
          additionalProperties: false,
        },
      },
    }, true),
    toolSpec("set_invoice_paid", "Mark one open invoice from list_unpaid as paid (paid true), or clear the mark (paid false). A marked document leaves list_unpaid and the unpaid total, and clearing the mark lists it again; marking again keeps the first time. A line list_unpaid does not list is refused (invoice not found). Totals and the P&L do not change. Undo is kind invoice_paid with the transaction id.", {
      idempotency_key: { type: "string" },
      transaction_id: { type: "string" },
      paid: { type: "boolean" },
    }, true),
    toolSpec("link_invoice_payment", "Link one open customer invoice from list_unpaid (invoice_id) to the Mercury deposit that paid it (transaction_id, a deposit of the same gross amount and customer, dated on or after the invoice). The invoice leaves list_unpaid; the deposit is linked to it and cannot pay another. A deposit that does not match is refused (payment not matched), a deposit already linked to an invoice is refused (payment already linked), an invoice marked paid is refused (invoice already marked paid), and an invoice list_unpaid does not list is refused (invoice not found). Totals and the P&L do not change. Undo is kind invoice_link with the invoice id: it takes the link away, and is a conflict when the link changed since.", {
      idempotency_key: { type: "string" },
      invoice_id: { type: "string" },
      transaction_id: { type: "string" },
    }, true),
    toolSpec("dismiss_invoice_match", "Say that a deposit is not the payment of one open invoice from list_unpaid (\"לא זה\"): list_unpaid stops offering that deposit as the invoice's match, and the invoice stays open. Dismissing again keeps the first time. A deposit of the company is needed (payment not matched otherwise), and an invoice list_unpaid does not list is refused (invoice not found). Undo is kind invoice_dismiss with the invoice id: it takes the dismissal away when this write added it, and is a conflict when it changed since.", {
      idempotency_key: { type: "string" },
      invoice_id: { type: "string" },
      transaction_id: { type: "string" },
    }, true),
    toolSpec("detach_loan_payment", "Take one line off the loan it was attached to (attach_loan_payment, or matched in the app): its interest, escrow, principal and fees parts are removed, so the line counts whole under its own category again and the loan balance no longer counts its principal. The line keeps its project and category (undo of loan_split gives back a project the attach filed, but only before the detach or after undoing it). A line with no loan split is refused (line has no loan split). Returns the loan_id and the parts taken off, in cents. Undo is kind loan_detach with the transaction id: it puts the same parts back, and is a conflict when the line was matched again, the parts no longer fit (the line or the loan changed), or a demand loan has a later payment matched since.", {
      idempotency_key: { type: "string" },
      transaction_id: { type: "string" },
    }, true),
    toolSpec("set_loan_part_category", "Set the category of one part (interest, escrow, principal or fees) of attached loan payments (FLOW-148, decision 0227): transaction_ids lists 1 to 100 lines, each once; the lines stay attached to their loans, so the loan's balance, history and paid interest do not change. category_id must be the company's and fit the part (interest and escrow: any expense category, in or out of the P&L, such as a kept-out holding-costs category during a rehab and an interest category in the P&L after it; principal: an expense category kept out; fees: any expense category that is not a built-in loan category, or the built-in interest one; else category does not fit the loan part, or category not found). null puts the part back on the category the payment would take now: the loan's switch in force on its date, else the loan's category, else the default. Each part counts in the P&L by its new category. All or nothing: a line that is not found (transaction not found), has no loan split (line has no loan split) or has no such part (payment has no such part, e.g. fees) refuses the whole call. Returns id (the write), part, category_id and lines (transaction_id, loan_id, previous_category_id, category_id); undo is kind loan_part_category with that id and puts every part back, a conflict when any of them changed since.", {
      idempotency_key: { type: "string" },
      transaction_ids: { type: "array", items: { type: "string" }, minItems: 1, maxItems: 100 },
      part: { type: "string", enum: ["interest", "escrow", "principal", "fees"] },
      category_id: { type: ["string", "null"] },
    }, true),
    toolSpec("set_loan_category_from", "From effective_date (YYYY-MM-DD) on, file one part (interest, escrow, principal or fees) of a loan's payments under category_id (FLOW-148, decision 0227), for example interest kept out as a holding cost while a rehab runs and in the P&L from the day it ends. A payment attached later takes the switch in force on its own date (the latest on or before it), so a payment dated before the switch keeps the loan's category even when it is attached after; a category the attach names still wins. category_id fits the part as in update_loan (category does not fit the loan part, category not found); a second call for the same date replaces that switch, and null removes it (switch not found when there is none). A date before the loan's start_date is refused (switch before the loan start). Payments already attached keep their categories unless apply_to_existing is true: then every payment of that part dated from effective_date until the next switch (all of them after it when there is none) is re-filed under the category now in force on its date, including a part whose category was named by hand. Returns id (the write), the switch, previous_category_id and moved (transaction_id, doc_date, previous_category_id, category_id); undo is kind loan_category_from with that id and puts the switch and every moved part back, all or nothing: a conflict when any of them changed since. list_loans shows category_switches.", {
      idempotency_key: { type: "string" },
      loan_id: { type: "string" },
      part: { type: "string", enum: ["interest", "escrow", "principal", "fees"] },
      effective_date: { type: "string" },
      category_id: { type: ["string", "null"] },
      apply_to_existing: { type: "boolean" },
    }, true),
    toolSpec("delete_loan", "Delete a loan with its rate rows and the split parts of every payment matched to it: those payments count whole again under their own categories, and the loan's principal no longer counts. Returns the loan's name and payments (how many lines were unmatched). Undo is kind loan_delete with the loan id: it puts back the loan, its rates and its parts, and is a conflict when a payment was removed, matched again or changed since, or not_found when the owner already restored it in the app.", {
      idempotency_key: { type: "string" },
      loan_id: { type: "string" },
    }, true),
    toolSpec("reorder_loans", "Save the order of the loans list: loan_ids names every loan of the company once (open and closed; list_loans gives them), first to last. A list that leaves one out, names one twice or names another company's loan is validation. list_loans returns loans in this order; a loan added since goes last. Undo is kind loan_order with the id this returns (the company id): it puts back the order before, and is a conflict when the order changed or a loan was added or deleted since.", {
      idempotency_key: { type: "string" },
      loan_ids: { type: "array", items: { type: "string" } },
    }, true),
    toolSpec("set_project_investment", "Set a project's investment figures: currency (ISO code like USD or ILS, default ILS: the currency of the figures, rehab and equity; it cannot be cleared), purchase_minor (what it cost to buy), arv_minor (the after-repair value), value_minor (what it is worth today), all in minor units of that currency (cents for USD), and value_date (YYYY-MM-DD, when that value was estimated; every value is kept by its date for get_property_returns appreciation, and a value for an earlier date drops the later ones), units (how many units the property has, 1 to 9999), land_minor (the land's part of the purchase, for the depreciation in get_property_returns) and selling_cost_bp (the costs of selling: agent, closing and transfer taxes, in basis points of the ARV, 0 to 3000; null is the default 8%, for a renovation's net profit in get_property_returns). Name at least one; a key left out keeps its figure and null clears it. Amounts are whole minor units, 0 or more. Changing the currency does not convert the figures. get_project returns them in investment with rehab and equity. Returns the currency and figures after. Undo is kind project_investment with the project id: it puts back the currency and figures before, and is a conflict when they changed since. Another company's project is refused (project not found).", {
      idempotency_key: { type: "string" },
      project_id: { type: "string" },
      currency: { type: "string", pattern: "^[A-Z]{3}$" },
      purchase_minor: { type: ["integer", "null"] },
      arv_minor: { type: ["integer", "null"] },
      value_minor: { type: ["integer", "null"] },
      value_date: { type: ["string", "null"] },
      units: { type: ["integer", "null"], minimum: 1, maximum: 9999 },
      land_minor: { type: ["integer", "null"] },
      selling_cost_bp: { type: ["integer", "null"], minimum: 0, maximum: 3000 },
    }, true),
    toolSpec("set_category_rehab", "Count a category as rehab on projects (rehab true), leave it out (false), or follow the default (null). By default every category counts but those kept out of the P&L and the loan parts (interest, escrow, principal, and a payment's fees part in any category unless that category is switched on). Switching on the principal category counts repayments, while the loan is already in current equity. rehab is get_project's investment.rehab_minor. Returns rehab and in_rehab (what the category comes to). Undo is kind category_rehab with the category id: it puts back the setting before, and is a conflict when it changed since. Refused while it would move a figure in a closed period (the books are closed through YYYY-MM-DD: this setting changes them); move the closed date back with set_books_closed_through first.", {
      idempotency_key: { type: "string" },
      category_id: { type: "string" },
      rehab: { type: ["boolean", "null"] },
    }, true),
    toolSpec("remember_supplier_category", "File the supplier's next lines in this line's category: the supplier's remembered category, which a sync gives each new expense line from that supplier. Earlier lines do not change. transaction_id is an expense line with a supplier and a category of its own (not a split, a shared line or a loan category); category_id is the category the line holds now (get_expense.category_id), and the call is a conflict when the line holds another one by then. Returns supplier_id, supplier_name, category_id, category_name and prior_category_id (what the supplier had, or null). Refused: the line has no supplier, the line has no category, a split line is not remembered, a loan category is not remembered, transaction not found. Undo is kind supplier_category with the transaction id: it puts back the prior category, and is a conflict once the supplier remembers something else.", {
      idempotency_key: { type: "string" },
      transaction_id: { type: "string" },
      category_id: { type: "string" },
    }, true),
    toolSpec("delete_category", "Delete a category, even one with lines. Its lines lose the category and go back to review (לאישור) with none; a line split by category loses its whole split; suppliers forget it as their remembered category. Refused for a loan part category (loan category is fixed) and while a loan or a loan payment part uses it (a loan uses this category). Returns name and lines (how many lines on the books went back to review). Undo is kind category_delete with the category id: it puts the category back with its lines, splits and remembered suppliers, and is a conflict once one of those lines has a category or a split again, or the name is taken again.", {
      idempotency_key: { type: "string" },
      category_id: { type: "string" },
    }, true),
    toolSpec("move_category_lines", "Move every line of one category to another of the same kind, without hiding the source (merge_category hides it). Split parts, loan payment parts, loan part categories and remembered supplier categories move too. Refused when the target is the same category, hidden, of another kind, when a split line has parts in both, or when a loan part cannot take the target. Returns from, into and lines (lines on the books moved). Undo is kind category_move with the source category id: it moves exactly those back, and is a conflict once any of them was moved or re-tagged since.", {
      idempotency_key: { type: "string" },
      from_category_id: { type: "string" },
      into_category_id: { type: "string" },
    }, true),
    ...PROPERTY_WRITE_SPECS,
    ...MEMBER_SHARE_WRITE_SPECS,
    toolSpec("set_company_currency", "Set the company's base currency (owner only), a three-letter code such as ILS or USD. Nothing is converted: the base currency's row leads every by_currency list, it is the default for a new loan, a new project's investment and get_breakdown, and the *_minor twins of the ILS-only figures (get_home net_profit_minor, prev_* per currency, overhead_share_minor) are in it. Returns id, base_currency and prior. Undo is kind company_currency with the company id, a conflict once the currency was changed again.", {
      idempotency_key: { type: "string" },
      currency: { type: "string" },
    }, true),
    toolSpec("rename_category", "Rename a category (owner only), for example to Hebrew. name is 2 to 120 letters, trimmed, and must not be another category's of the same kind. The id stays, so its lines, splits, loans, remembered suppliers and flags stay; loan categories can be renamed (match them by loan_part). Returns category_id, name, prior (the old name) and undo_kind. Refused: category already exists, category name is too short, category name is too long, category not found. Undo is kind category_name with the category id, a conflict once it was renamed again or while another category has the old name.", {
      idempotency_key: { type: "string" },
      category_id: { type: "string" },
      name: { type: "string" },
    }, true),
    toolSpec("set_category_parent", "Put a category under a parent category (owner only), as a sub-category: one level, the same kind, and never a loan category; a parent keeps its own lines. null takes it out. Refusals: category_parent_nested (the parent has a parent, or the category has sub-categories), category_parent_kind, category_parent_loan_part. Returns category_id, parent_id, prior and undo_kind. Undo is kind category_parent with the category id, a conflict once the parent was changed again.", {
      idempotency_key: { type: "string" },
      category_id: { type: "string" },
      parent_id: { type: ["string", "null"] },
    }, true),
    toolSpec("set_category_group", "Older form of set_category_parent (FLOW-406): puts a category under the parent category with this name, making that parent when none has it (owner only); null or blank takes it out. Up to 40 letters, trimmed. Returns category_id, group_name, prior and undo_kind. Undo is kind category_group with the category id, a conflict once the group was changed again.", {
      idempotency_key: { type: "string" },
      category_id: { type: "string" },
      group_name: { type: ["string", "null"] },
    }, true),
    toolSpec("create_project_group", "Create a project group (owner only), 2 to 120 letters, a name the company doesn't use for another group. Returns id, name and undo_kind. Undo is kind project_group with the group id; it deletes the group while it holds no project, a conflict otherwise.", {
      idempotency_key: { type: "string" },
      name: { type: "string" },
    }, true),
    toolSpec("set_project_group", "Put a project in a group (owner only), or take it out with group_id null. A project is in one group at most; moving it to another takes it out of the first. Company totals don't change. Returns project_id, group_id, prior and undo_kind. Undo is kind project_group_member with the project id, a conflict once its group was changed again.", {
      idempotency_key: { type: "string" },
      project_id: { type: "string" },
      group_id: { type: ["string", "null"] },
    }, true),
    toolSpec("set_jev_mode", "Turn the Jev AI tagger on or off and choose its mode, as Settings → תיוג חכם does (members who can write, not a viewer). enabled is the switch; mode is shadow (suggestions only), auto (Jev fills a project and category at or above the threshold; the owner still approves every line, and undo_jev_prefill takes a fill back) or off; threshold is 0.50 to 1 (the app offers 0.80, 0.85, 0.90 and 0.95). A mode or threshold left out keeps the stored one (shadow and 0.90 at first). Mode off is off: enabled is stored and returned false with it. Returns id (the company), enabled, mode, threshold, prior (the values before, or null when Jev was never set) and undo_kind. Undo is kind jev_mode with the company id: it puts the values before back, a conflict once they changed again. get_jev_status reads the current values.", {
      idempotency_key: { type: "string" },
      enabled: { type: "boolean" },
      mode: { type: "string", enum: ["off", "shadow", "auto"] },
      threshold: { type: "number" },
    }, true),
    toolSpec("set_category_cash", "Count a category in the cash view (get_cash_months) or keep it out. in_cash false leaves its lines out of the view, unless a line's own set_line_cash keeps it in; a line whose category is only a guess still counts. Separate from the P&L switch (set_category_pnl). Returns id, in_cash and undo_kind; undo is kind category_cash with the category id, a conflict once the flag was changed again. Refused while it would move a figure in a closed period (the books are closed through YYYY-MM-DD: this setting changes them); move the closed date back with set_books_closed_through first.", {
      idempotency_key: { type: "string" },
      category_id: { type: "string" },
      in_cash: { type: "boolean" },
    }, true),
    toolSpec("set_line_cash", "Take one line out of the cash view (in_cash false), keep it in although its category is out (in_cash true), or follow its category again (in_cash null). Covers every part of a split line or a loan payment. Separate from the P&L switch (set_line_pnl). Returns id, in_cash_override, cash_state (in, out or mixed) and undo_kind; undo is kind line_cash with the transaction id, a conflict once the line's switch was changed again.", {
      idempotency_key: { type: "string" },
      transaction_id: { type: "string" },
      in_cash: { type: ["boolean", "null"] },
    }, true),
    toolSpec("set_lines_cash", "set_line_cash for up to 200 lines in one write. Partial success is allowed. undo_batch with the returned batch_key undoes the rows that succeeded.", {
      idempotency_key: { type: "string" },
      items: {
        type: "array",
        items: {
          type: "object",
          properties: {
            transaction_id: { type: "string" },
            in_cash: { type: ["boolean", "null"] },
          },
          required: ["transaction_id", "in_cash"],
          additionalProperties: false,
        },
      },
    }, true),
    toolSpec("set_cash_basis", "Set the month the cash view counts a line in (owner only): paid (the default) is the payment date, and an open invoice is not cash yet; invoice is the document date, open invoices included. It is the company's one date choice: the P&L tools called without a basis follow it too (paid as cash, invoice as invoiced), as the app does. Returns basis, prior_basis and undo_kind; undo is kind cash_basis with the company id (id in the result), a conflict once the basis was changed again. Refused while it would move a figure in a closed period (the books are closed through YYYY-MM-DD: this setting changes them); move the closed date back with set_books_closed_through first.", {
      idempotency_key: { type: "string" },
      basis: { type: "string", enum: ["paid", "invoice"] },
    }, true),
    toolSpec("set_line_recurring", "Mark a line's supplier (or customer) recurring (true) or not (false) in that line's currency, or leave it to the automatic rule again (null). The switch wins over the rule in get_missing_bills, get_recurring_changes and get_expected_months, and covers the line's charge: that party's lines in that currency for the line's project (one charge per project), so another project's charge of the same party is unchanged. A charge marked recurring with no complete month yet takes this month's amount and day. A line with no supplier or customer is refused. Returns the state as get_line_recurring, plus id and undo_kind; undo is kind line_recurring with the transaction id, a conflict once the switch was changed again. Optional project_id names another project's charge the line feeds (a split line's part for that project, the only way to reach a charge with no line of its own); a project the line does not feed is refused (validation). The undo keeps that charge.", {
      idempotency_key: { type: "string" },
      transaction_id: { type: "string" },
      recurring: { type: ["boolean", "null"] },
      project_id: { type: "string" },
    }, true),
    toolSpec("set_line_pace", "Set how often a line's charge recurs (that supplier or customer in that line's currency, for the line's project): month, 2months, quarter or year; null goes back to the detected pace. Late bills (get_missing_bills) and expected months follow it. It does not make a party recurring; set_line_recurring does. Returns the state as get_line_recurring, plus id and undo_kind; undo is kind line_pace with the transaction id, a conflict once the pace was changed again. Optional project_id names another project's charge the line feeds (a split line's part for that project, the only way to reach a charge with no line of its own); a project the line does not feed is refused (validation). The undo keeps that charge.", {
      idempotency_key: { type: "string" },
      transaction_id: { type: "string" },
      pace: { type: ["string", "null"], enum: ["month", "2months", "quarter", "year", null] },
      project_id: { type: "string" },
    }, true),
    toolSpec("set_line_usual_amount", "Set the usual amount of a line's recurring charge (that supplier or customer in that line's currency, for the line's project), in major units of that currency (1700 or \"1,700.00\"), positive and under 10,000,000,000; null goes back to the amount computed from its months. It replaces the computed usual amount in get_recurring_schedule, get_line_recurring, get_expected_months, get_recurring_changes, get_missing_bills and the forecast (typical_amount_source owner); days and pace are unchanged. A charge marked recurring (set_line_recurring) with no complete month yet uses it too. It does not make a charge recurring. A line with no supplier or customer is refused. Returns transaction_id, party, project_id, owner_amount_minor, recurring, typical_amount_minor (signed, expenses negative; null when the charge does not recur), typical_amount_source, id and undo_kind; undo is kind line_amount with the transaction id, a conflict once the amount was changed again. Optional project_id names another project's charge the line feeds (a split line's part for that project, the only way to reach a charge with no line of its own); a project the line does not feed is refused (validation). The undo keeps that charge.", {
      idempotency_key: { type: "string" },
      transaction_id: { type: "string" },
      amount: { type: ["number", "string", "null"] },
      project_id: { type: "string" },
    }, true),
    toolSpec("answer_recurring_match", "Answer a late bill's suggestion (get_missing_bills suggestion): is match_party_id the same supplier (or customer) as the recurring party_id under another name? true counts every line of match_party_id as party_id's in get_missing_bills, get_recurring_this_month, get_recurring_changes, get_expected_months and get_line_recurring, so its bill arrives; false stops suggesting the pair; null takes the answer back. Never answer without the user's word: a different name is never merged by itself. A party is the same as one recurring party at most, and a matched party takes no matches of its own (refused: already matched). Returns direction, party_id, match_party_id, same, id and undo_kind; undo is kind recurring_match with match_party_id, a conflict once the answer changed again.", {
      idempotency_key: { type: "string" },
      direction: { type: "string", enum: ["expense", "income"] },
      party_id: { type: "string" },
      match_party_id: { type: "string" },
      same: { type: ["boolean", "null"] },
    }, true),
    toolSpec("reassign_recurring_charge", "Move every payment of a recurring charge (get_recurring_schedule: a supplier or customer in one direction and currency; with charge_project_id, the charge of a party split by project) to project_id, to category_id, or both, the earlier payments too. A project keeps each payment's category; a category keeps each payment's project; the category's kind is the charge's direction. A shared cost and a line split into parts keep their parts, and a payment already so is left: each is counted in skipped. Never move a charge without the user's word. The server decides which payments: a party whose lines reach two projects or more is split, and charge_project_id must be the charge's project (the schedule row's project_id); otherwise every line of the party counts, at any date. Refused: validation (no pick, or a charge_project_id that is not the charge's; more than 5000 payments), project not found, category not found. Returns batch_key, changed, skipped, split and results (transaction_id, ok, undo_kind reassign per changed payment); undo_batch with batch_key puts every one back.", {
      idempotency_key: { type: "string" },
      direction: { type: "string", enum: ["expense", "income"] },
      party_id: { type: "string" },
      currency: { type: "string" },
      charge_project_id: { type: "string" },
      project_id: { type: "string" },
      category_id: { type: "string" },
    }, true),
    toolSpec("undo_jev_prefill", "Undo Jev's auto fill on one open review line (auto mode): put back the project, its allocation and the category the line had before Jev filled it, or clear the loan split Jev wrote (a loan payment Jev split onto its loan, decision 0254; data.loan_id names the loan, null otherwise). Only while the line is still open and still holds Jev's values: a line the owner has changed since is a conflict (line changed since), a line with no fill to undo is not_found (nothing to undo), and a filed line is already_closed. Lines Jev filled show prefilled true in get_jev_suggestions. The line stays in review; it is not approved.", {
      idempotency_key: { type: "string" },
      transaction_id: { type: "string" },
    }, true),
    toolSpec("undo", "Undo one assistant write recorded for this user.", {
      idempotency_key: { type: "string" },
      kind: { type: "string", enum: [...UNDO_KINDS] },
      id: { type: "string" },
    }, true),
    toolSpec("undo_batch", "Undo every successful row from a prior assign_expenses, set_lines_pnl, set_lines_cash, create_projects, create_categories or reassign_recurring_charge batch.", {
      idempotency_key: { type: "string" },
      batch_key: { type: "string" },
    }, true),
    ...THREAD_WRITE_SPECS, ...END_DATE_WRITE_SPECS, ...HANDOVER_WRITE_SPECS, ...UTILITY_WRITE_SPECS, ...HELD_WRITE_SPECS, ...NOT_RELEVANT_WRITE_SPECS, ...LOAN_REVIEW_WRITE_SPECS,
  ];
}

export function toolsFor(scope: string[]) {
  return [
    ...(scope.includes("read") ? readTools() : []),
    ...(scope.includes("write") ? writeTools() : []),
    ...(!scope.includes("read") && scope.includes("write") ? [syncStatusSpec()] : []),
  ];
}
