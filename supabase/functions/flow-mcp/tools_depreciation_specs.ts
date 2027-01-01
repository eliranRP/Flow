// MCP tools: the descriptions of FLOW-1385's fixed asset tools (decision 0274), listed in tools_specs.ts
// through tools_ledger_specs.ts.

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

const CLASSES =
  "asset_class: residential_rental (27.5 years, straight-line, mid-month: a rental building), nonresidential_real (39 years, straight-line, mid-month), macrs_3, macrs_5 (appliances, carpets, furniture in a rental, cars), macrs_7 (office furniture, equipment), macrs_15 (land improvements: fences, driveways, landscaping) — MACRS GDS with the half-year convention, 200% declining balance (150% for 15-year), from IRS Pub 946 Table A-1 — or straight_line with recovery_years you give (1 to 50, whole or half years) and an optional salvage_minor. Mid-quarter convention, bonus depreciation and section 179 are not modeled; book those by hand with create_journal_entry.";

const ASSET =
  "An asset: asset_id, name, description, project_id and project_name, asset_class, method (straight_line_mid_month, macrs_200db_half_year, macrs_150db_half_year, straight_line), recovery_years, placed_in_service, currency, cost_basis_minor, land_minor (not depreciated), salvage_minor, depreciable_minor (cost less land less salvage), expense_category_id and expense_category_name, accum_account_id (Accumulated depreciation), prior_depreciation_minor and prior_through, posted_minor (on the books from Flow's entries), planned_minor (months not posted yet), accumulated_minor (prior plus posted), net_book_value_minor (cost less accumulated), months_posted, next_date (the next month to post), last_period, status (active, fully_depreciated, disposed), created_at, and unadopted_manual_minor (depreciation credited by hand to Accumulated depreciation on the asset's project after prior_through, in no schedule: above 0 it would count twice; adopt it with update_fixed_asset's prior_depreciation_minor and prior_through, or reverse it).";

const RULES =
  "Rules: each month of depreciation is a journal entry dated the month's last day that debits the expense category (default the expense category named Depreciation, made when missing) on the asset's project and credits Accumulated depreciation, so it is in the P&L and the balance sheet (net book value in get_account_balances) but moves no cash; a daily job posts each month when it is due, and a create, change or undo posts every month already due at once (a placed_in_service in the past backfills); the months add up to the depreciable basis to the cent. A posted month's entry is locked: undo, delete, reversal or change of it is refused (the entry belongs to a depreciation schedule): change the asset instead. A month on or before the books-closed date is never posted, changed or removed (the books are closed through YYYY-MM-DD), and set_books_closed_through waits for the due months (a due depreciation month is not posted yet: the daily job posts it at 00:47 UTC). Depreciation already booked by hand: give prior_depreciation_minor (the total booked, e.g. from get_account_lines on Accumulated depreciation for the project) and prior_through (a day in the last month it covers, YYYY-MM-DD; kept as that month's last day); those months post nothing and the rest of the basis is spread over the later months, so nothing counts twice.";

export const DEPRECIATION_READ_SPECS = [
  spec(
    "list_fixed_assets",
    `The company's fixed assets (FLOW-1385, decision 0274; any member reads it), by date placed in service: assets[]. Filters: status (active, fully_depreciated or disposed) and project_id. ${ASSET} A disposed asset also has disposed_on, disposal_kind (sold or retired) and disposal_proceeds_minor (null when none was given).`,
    { status: { type: ["string", "null"], enum: ["active", "fully_depreciated", "disposed", null] }, project_id: { type: ["string", "null"] } },
    false,
  ),
  spec(
    "get_fixed_asset",
    `One fixed asset with its schedule (FLOW-1385; any member reads it). An asset as in list_fixed_assets, a disposed one's date, kind and proceeds being in disposal. Also rows[] (due_date: the last day of the row's month; amount_minor; state posted, planned or prior, prior being depreciation booked before Flow posted; entry_id: the journal entry of a posted month), in month order, every month by default (rows planned: only the months not posted yet, each with due_date and amount_minor alone, as all are planned and have no entry; rows none: no rows[]) and disposal (null, or disposed_on, kind, proceeds_minor, depreciation_taken_minor, adjusted_basis_minor, gain_minor (null without proceeds; negative is a loss), recapture_kind (unrecaptured_section_1250 for real property, section_1245 otherwise) and recapture_minor: the part of the gain that is depreciation taken). Refused: asset not found (another company's or an unknown id).`,
    { asset_id: { type: "string" }, rows: { type: ["string", "null"], enum: ["all", "planned", "none", null] } },
    false,
  ),
];

export const DEPRECIATION_WRITE_SPECS = [
  spec(
    "create_fixed_asset",
    `Create a fixed asset that depreciates itself (FLOW-1385, decision 0274; owner or editor). name (1 to 120); ${CLASSES} placed_in_service (YYYY-MM-DD, from 1950-01-01, not after today); cost_basis_minor (the asset's cost, positive, minor units; for a building the purchase price and capitalized closing costs); land_minor (the part of the cost that is land, never depreciated, default 0); project_id (the property; null for company-wide); expense_category_id (an expense category counted in the P&L; default Depreciation); currency (default the company's base currency); prior_depreciation_minor and prior_through (depreciation already booked, both or neither); description (1 to 500). A capital improvement (a new roof, a remodel) is its own asset with its own date placed in service. ${RULES} Refused: placed_in_service is after today; prior_through is after today; land and salvage must be below the cost basis; salvage is only for straight_line; prior_through is before placed_in_service; prior_through is before the first month of depreciation; prior depreciation is above the depreciable basis; project not found; the category must be an expense category counted in the P&L; the books are closed through YYYY-MM-DD (a month due in a closed period: give prior depreciation through the closed date). Returns the asset and undo_kind fixed_asset_create; undo is kind fixed_asset_create with the asset id and removes the asset and its entries while it reads as written (conflict once the daily job posted a month since: use delete_fixed_asset).`,
    {
      idempotency_key: { type: "string" },
      name: { type: "string" },
      asset_class: { type: "string", enum: ["residential_rental", "nonresidential_real", "macrs_3", "macrs_5", "macrs_7", "macrs_15", "straight_line"] },
      placed_in_service: { type: "string" },
      cost_basis_minor: { type: "integer" },
      project_id: { type: ["string", "null"] },
      land_minor: { type: ["integer", "null"] },
      salvage_minor: { type: ["integer", "null"] },
      recovery_years: { type: ["number", "null"] },
      expense_category_id: { type: ["string", "null"] },
      prior_depreciation_minor: { type: ["integer", "null"] },
      prior_through: { type: ["string", "null"] },
      currency: { type: ["string", "null"] },
      description: { type: ["string", "null"] },
    },
    true,
  ),
  spec(
    "update_fixed_asset",
    `Change a fixed asset (FLOW-1385; owner or editor). changes holds only what changes: name, description, project_id, cost_basis_minor, land_minor, salvage_minor, recovery_years, expense_category_id, prior_depreciation_minor, prior_through, and, while no month is posted, asset_class and placed_in_service. The months already posted stay as they were posted (their project and category too); the rest of the depreciable basis is spread again over the months not posted. Rules as in create_fixed_asset. Refused: asset not found; the asset is disposed; depreciation is already posted (asset_class or placed_in_service after a month posted: delete the asset and create it again); depreciation is already posted through prior_through; depreciation already posted is above the new basis; every month is posted: add the change as its own asset; create_fixed_asset's refusals. Returns the asset and undo_kind fixed_asset_update; undo is kind fixed_asset_update with the asset id and puts it back while it reads as written.`,
    { idempotency_key: { type: "string" }, asset_id: { type: "string" }, changes: { type: "object" } },
    true,
  ),
  spec(
    "dispose_fixed_asset",
    `The asset was sold or retired (FLOW-1385; owner or editor): disposed_on (YYYY-MM-DD, from placed_in_service to today), kind (sold or retired) and proceeds_minor (the sale price less selling costs, optional). Depreciation stops in the month of disposal: half that month for residential_rental and nonresidential_real (mid-month), half that year's for MACRS (none in the year placed in service), the full month for straight_line; months after it are removed, their posted entries with them, and a posted month the disposal changes (its month, or its year for MACRS) is posted again at its new amount (entries_replaced counts them). This does not book the sale itself: the sale's bank lines and categories do. Refused: asset not found; the asset is disposed; disposed_on must be between placed_in_service and today; prior_through is after disposed_on; the books are closed through YYYY-MM-DD. Returns the asset, disposal (as in get_fixed_asset: adjusted basis, gain or loss, recapture) and undo_kind fixed_asset_dispose; undo is kind fixed_asset_dispose with the asset id and puts the schedule back while it reads as written.`,
    {
      idempotency_key: { type: "string" },
      asset_id: { type: "string" },
      disposed_on: { type: "string" },
      kind: { type: "string", enum: ["sold", "retired"] },
      proceeds_minor: { type: ["integer", "null"] },
    },
    true,
  ),
  spec(
    "delete_fixed_asset",
    "Delete a fixed asset (FLOW-1385; owner or editor): its months and every posted entry go, so its depreciation leaves the P&L and the balance sheet. Refused: asset not found; the books are closed through YYYY-MM-DD (a posted month in a closed period). Returns asset_id, entries_removed and undo_kind fixed_asset_delete; undo is kind fixed_asset_delete with the asset id and creates it again, posting the due months.",
    { idempotency_key: { type: "string" }, asset_id: { type: "string" } },
    true,
  ),
];
