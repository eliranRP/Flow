// MCP tools: the descriptions of FLOW-1386's extended reports (decision 0275), listed in tools_specs.ts
// through tools_ledger_specs.ts.

function spec(name: string, description: string, properties: Record<string, unknown>) {
  return {
    name,
    description,
    inputSchema: { type: "object", properties, additionalProperties: false },
    annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true },
  };
}

const RULE =
  "Rule: the ledger legs of posted lines that are not removed, by each line's date (as get_balance_sheet); per currency, never converted; debit_minor and credit_minor are both positive.";

export const REPORT_EXT_SPECS = [
  spec(
    "get_trial_balance",
    `The trial balance (FLOW-1386, decision 0275; any member reads it) as of as_of (YYYY-MM-DD, default today): per currency, accounts[] (account_id, name, type, debit_minor, credit_minor; asset, liability and equity from the start; income and expense from year_start, default 1 January of as_of's year), a 'Retained earnings (prior periods)' line for the P&L before year_start, total_debit_minor, total_credit_minor and balanced (they are equal). project_id narrows to one project (a cross-project journal entry can then leave it unbalanced). ${RULE}`,
    { as_of: { type: ["string", "null"] }, year_start: { type: ["string", "null"] }, project_id: { type: ["string", "null"] } },
  ),
  spec(
    "get_general_ledger",
    `The general ledger (FLOW-1386; any member reads it) for from..to (YYYY-MM-DD, both required). Without account_id: every account with activity or a balance, per currency: opening_minor (balance before from), debit_minor, credit_minor, closing_minor and lines (count); balances are debit positive, credit negative. With account_id (any account: bank, income, expense, asset, liability, equity): account, opening[] per currency, and lines[] oldest first (date, transaction_id, description, reference, project_id, project_name, currency, debit_minor, credit_minor, balance_minor: the running balance), paged by limit (1 to 500, default 100) and offset, with has_more. Filters: project_id, currency. Refused: account not found. Rule as in get_trial_balance.`,
    {
      from: { type: "string" },
      to: { type: "string" },
      account_id: { type: ["string", "null"] },
      project_id: { type: ["string", "null"] },
      currency: { type: ["string", "null"] },
      limit: { type: ["integer", "null"] },
      offset: { type: ["integer", "null"] },
    },
  ),
  spec(
    "get_journal",
    `The journal (FLOW-1386; any member reads it): every line in from..to with its legs, oldest first. entries[] (transaction_id, date, currency, description, source, kind journal_entry, bank or other, reference, legs[] (account_id, account_name, account_type, project_id, debit_minor, credit_minor; debits first), balanced), has_more, limit (1 to 200, default 50) and offset. project_id keeps the lines with a leg on that project, with all their legs. Rule as in get_trial_balance.`,
    {
      from: { type: "string" },
      to: { type: "string" },
      project_id: { type: ["string", "null"] },
      limit: { type: ["integer", "null"] },
      offset: { type: ["integer", "null"] },
    },
  ),
  spec(
    "get_cash_flow_statement",
    `The cash flow statement, indirect method (FLOW-1386; any member reads it), for from..to: per currency, net_income_minor, depreciation_minor (added back), operating (total_minor: net income, depreciation and the operating changes; changes[]: escrow, security deposits, prepaid, transfers in transit, suspense and other system accounts), investing (Property and other asset accounts) and financing (Loan principal, Owner capital, other liabilities and equity), each change as its cash effect (an increase in an asset is negative), net_change_minor, cash_opening_minor, cash_change_minor and cash_closing_minor (the bank accounts), and reconciles (net_change equals the bank's change). Rule as in get_trial_balance.`,
    { from: { type: "string" }, to: { type: "string" }, project_id: { type: ["string", "null"] } },
  ),
  spec(
    "get_depreciation_schedule",
    "The depreciation schedule of a year (FLOW-1386, FLOW-1385; any member reads it): year (default this year), assets[] (asset_id, name, project_id, project_name, asset_class, recovery_years, placed_in_service, currency, cost_basis_minor, land_minor, depreciable_minor, accumulated_start_minor, depreciation_minor (the year's), posted_minor, planned_minor (not posted yet), prior_minor (booked before Flow), accumulated_end_minor, net_book_value_end_minor, disposed_on), by_project[] (the year's depreciation per property, for Schedule E line 18), placed_in_service_this_year[] (per class: basis_minor, depreciation_minor, assets; for Form 4562), and note. It is the fixed assets' schedules (create_fixed_asset); depreciation booked only by hand is not in it. A CPA prepares the return.",
    { year: { type: ["integer", "null"] }, project_id: { type: ["string", "null"] } },
  ),
  spec(
    "get_pnl_comparison",
    "The P&L compared (FLOW-1386; any member reads it), from get_pnl_statement's numbers. compare previous_period (the same number of days just before from), previous_year (the same dates a year earlier) or months (one column per month of from..to, at most 24). For previous_period and previous_year: previous_from, previous_to and per currency income, expense and net, each { current_minor, previous_minor, change_minor, change_percent (null when previous is 0) }, and lines[] per category (kind, category_id, name and the same four), largest change first. For months: months[] and per currency income_minor[], expense_minor[], net_minor[] and lines[] (kind, category_id, name, amount_minor[]), one value per month. project_id and basis (cash or invoiced) as in get_pnl_statement.",
    {
      from: { type: "string" },
      to: { type: "string" },
      compare: { type: "string", enum: ["previous_period", "previous_year", "months"] },
      project_id: { type: ["string", "null"] },
      basis: { type: ["string", "null"], enum: ["cash", "invoiced", null] },
    },
  ),
  spec(
    "get_balance_sheet_comparison",
    "The balance sheet at two dates (FLOW-1386; any member reads it), from get_balance_sheet's numbers: as_of and compare_as_of (YYYY-MM-DD), per currency totals (assets, liabilities, equity, retained_earnings) and accounts[] (section, account_id, name), each { current_minor, previous_minor, change_minor, change_percent }. project_id as in get_balance_sheet.",
    { as_of: { type: "string" }, compare_as_of: { type: "string" }, project_id: { type: ["string", "null"] } },
  ),
];
