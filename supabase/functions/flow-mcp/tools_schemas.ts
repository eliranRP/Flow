// MCP tools: the read and write tool names, the scope allowlist and the zod schemas for write arguments.
// Split out of tools.ts (FLOW-807). Decision 0080.
import { z } from "zod";
import { LOAN_TERM_MONTHS_MAX, type LoanKind } from "../../../packages/shared/src/loan-schedule.ts";
import { DATE, fail, shownKey, type ToolResult, UUID } from "./tools_args.ts";
import { FORECAST_ALLOWED } from "./tools_forecast_schemas.ts";
import { FORECAST_READ_ALLOWED, FORECAST_READS } from "./tools_forecast_read.ts";
import { PROJECT_FORECAST_ALLOWED } from "./tools_project_forecast.ts";
import { BANK_ALLOWED } from "./tools_bank.ts";
import { LEDGER_ALLOWED } from "./tools_ledger.ts";
import { THREAD_ALLOWED, THREAD_UNDO_KINDS } from "./tools_thread.ts";
import { MEMBER_SHARE_ALLOWED, MEMBER_SHARE_READS } from "./tools_member_share.ts";
import { PROPERTY_ALLOWED, PROPERTY_READS } from "./tools_property.ts";
import { HANDOVER_ALLOWED, HANDOVER_UNDO_KINDS } from "./tools_handover.ts";
import { END_DATE_ALLOWED, END_DATE_UNDO_KINDS } from "./tools_end_date.ts";
import { UTILITY_ALLOWED, UTILITY_READS, UTILITY_UNDO_KINDS, UTILITY_WRITES } from "./tools_utility_refunds.ts";
import { HELD_ALLOWED, HELD_UNDO_KINDS, HELD_WRITES } from "./tools_held.ts";
import { NOT_RELEVANT_ALLOWED, NOT_RELEVANT_UNDO_KINDS, NOT_RELEVANT_WRITES } from "./tools_not_relevant.ts";
import { LOAN_REVIEW_ALLOWED, LOAN_REVIEW_UNDO_KINDS, LOAN_REVIEW_WRITES } from "./tools_loan_review.ts";
import { linePartSchema, linePartsProblem } from "./tools_split_schemas.ts";

export const READ_TOOL_NAMES = [
  "list_projects",
  "get_project",
  "get_project_categories",
  "list_project_groups",
  "get_project_group",
  "list_categories",
  "list_review",
  "get_expense",
  "search_expenses",
  "get_totals",
  "list_loans",
  "get_loan_schedule",
  "get_loans_paid",
  "get_sync_status",
  "get_breakdown",
  ...PROPERTY_READS,
  ...MEMBER_SHARE_READS, ...UTILITY_READS,
  "get_jev_status",
  "get_jev_accuracy",
  "get_profit_months",
  "get_project_cash_months",
  "get_project_cash_lines",
  "get_anomalies",
  "get_jev_suggestions",
  "get_missing_bills",
  "get_expected_months",
  "get_recurring_changes",
  "get_line_recurring",
  "get_line_charges",
  "get_recurring_this_month",
  "get_recurring_schedule",
  "list_recurring_amount_changes",
  "list_unpaid",
  "get_setup_suggestions",
  "list_team",
  "get_cash_months",
  "get_cash_years",
  "get_cash_lines",
  "get_started", "match_lines", "get_forecast", ...FORECAST_READS, "get_project_forecast_edits", "get_company_next_month_inputs", "list_bank_connections", "list_transfer_matches",
  "list_accounts", "get_line_legs", "get_journal_entry_history", "get_account_balances", "get_balance_sheet", "get_account_lines", "get_pnl_statement", "export_report", "list_prepaid_schedules", "get_prepaid_schedule", "get_audit_log", "get_record_history", "verify_audit_trail", "get_changes_after_close", "list_fixed_assets", "get_fixed_asset", "get_trial_balance", "get_general_ledger", "get_journal", "get_cash_flow_statement", "get_depreciation_schedule", "get_pnl_comparison", "get_balance_sheet_comparison", "list_reconciliations", "get_reconciliation", "get_weekly_summary", "get_transaction_thread",
] as const;

/** Read tool that a write-only token may also call: it polls that token's own sync job. */
export const SYNC_STATUS_TOOL = "get_sync_status";

export const WRITE_TOOL_NAMES = [
  "create_manual_entry", "book_line", "create_journal_entry", "update_journal_entry", "set_journal_entry_leg_project", "set_category_account", "create_account", "update_account", "archive_account", "restore_account", "merge_account", "create_prepaid_schedule", "attach_prepaid_refund", "update_prepaid_schedule", "end_prepaid_schedule", "delete_prepaid_schedule", "set_books_closed_through", "reverse_journal_entry", "create_fixed_asset", "update_fixed_asset", "dispose_fixed_asset", "delete_fixed_asset", "start_reconciliation", "clear_reconciliation_lines", "set_reconciliation",
  "attach_document",
  "add_transaction_note", "edit_transaction_note", "remove_transaction_note", "remove_transaction_file",
  "assign_expense",
  "assign_expense_split",
  "assign_expenses",
  "set_expense_category",
  "create_project",
  "update_project",
  "delete_project",
  "create_category",
  "create_projects",
  "create_categories",
  "sync_bank",
  "hide_category",
  "set_category_pnl",
  "set_overhead_project",
  "rename_company",
  "remove_member",
  "add_loan",
  "update_loan",
  "attach_loan_payment",
  "set_loan_rate",
  "set_loan_index",
  "set_loan_refinance",
  "set_index_rate",
  "split_line",
  "set_line_pnl",
  "set_lines_pnl",
  "set_invoice_paid",
  "link_invoice_payment",
  "dismiss_invoice_match",
  "detach_loan_payment",
  "set_loan_part_category",
  "set_loan_category_from",
  "delete_loan",
  "reorder_loans",
  "set_project_investment",
  "set_category_rehab",
  "remember_supplier_category",
  "delete_category",
  "move_category_lines",
  "set_company_currency", "set_tax_bracket", "set_land_account", "set_loan_closing_paid", "set_member_report", "refresh_treasury_yields",
  "rename_category",
  "set_category_group",
  "set_category_parent",
  "create_project_group",
  "set_project_group",
  ...NOT_RELEVANT_WRITES, ...LOAN_REVIEW_WRITES,
  "set_jev_mode",
  "set_category_cash",
  "set_line_cash",
  "set_lines_cash",
  "set_cash_basis",
  "set_line_recurring",
  "set_line_pace",
  "set_line_usual_amount",
  "set_line_end_date",
  "answer_recurring_match", "answer_recurring_handover", ...UTILITY_WRITES, ...HELD_WRITES,
  "reassign_recurring_charge",
  "undo_jev_prefill",
  "undo",
  "undo_batch",
  "set_forecast_item", "reset_forecast", "set_bank_accounts", "answer_bank_account", "confirm_transfer_match", "dismiss_transfer_match",
  "set_project_forecast_edit", "remove_project_forecast_row", "restore_project_forecast_row", "reset_project_forecast",
] as const;
export const ALLOWED: Record<string, Set<string>> = {
  list_projects: new Set(["from", "to", "basis"]),
  get_project: new Set(["id", "basis", "from", "to"]),
  get_project_categories: new Set(["id", "months"]),
  list_project_groups: new Set(),
  get_project_group: new Set(["id", "basis", "from", "to"]),
  list_categories: new Set(),
  list_review: new Set(["direction", "reason", "supplier", "query", "from", "to", "limit", "offset"]),
  get_expense: new Set(["transaction_id"]),
  search_expenses: new Set(["scope", "query", "limit", "offset", "from", "to", "project_id", "category_id", "category_exact", "direction", "amount", "amount_min", "amount_max", "amount_minor", "amount_min_minor", "amount_max_minor"]),
  get_totals: new Set(["from", "to", "basis"]),
  list_loans: new Set(["include_closed"]),
  get_loan_schedule: new Set(["loan_id", "from", "limit", "as_of"]),
  get_loans_paid: new Set(["period", "year"]),
  get_sync_status: new Set(["job_id"]),
  get_breakdown: new Set(["direction", "from", "to", "group_by", "level", "basis", "group", "currency", "excluded", "limit", "offset", "project_id"]),
  get_jev_status: new Set(),
  get_started: new Set(),
  get_jev_accuracy: new Set(["from", "to"]),
  get_profit_months: new Set(["from", "to", "basis", "project_id"]),
  get_project_cash_months: new Set(["project_id", "months"]),
  get_project_cash_lines: new Set(["project_id", "month", "side", "currency", "limit", "offset"]),
  get_anomalies: new Set(),
  get_jev_suggestions: new Set(),
  get_missing_bills: new Set(),
  get_expected_months: new Set(["months", "project_id"]),
  get_recurring_changes: new Set(["project_id"]),
  get_line_recurring: new Set(["transaction_id"]),
  get_line_charges: new Set(["transaction_id"]),
  get_recurring_this_month: new Set(),
  get_recurring_schedule: new Set(),
  list_recurring_amount_changes: new Set(),
  list_unpaid: new Set(),
  list_team: new Set(),
  get_setup_suggestions: new Set(),
  get_cash_months: new Set(["months", "year", "to_day"]),
  get_weekly_summary: new Set(["week_start"]),
  get_cash_years: new Set(),
  get_cash_lines: new Set(["month", "side", "currency", "limit", "offset"]),
  match_lines: new Set(["rows", "window_days", "direction", "currency"]),
  ...FORECAST_ALLOWED, ...FORECAST_READ_ALLOWED, ...PROJECT_FORECAST_ALLOWED, ...BANK_ALLOWED, ...LEDGER_ALLOWED, ...THREAD_ALLOWED, ...PROPERTY_ALLOWED, ...MEMBER_SHARE_ALLOWED, ...END_DATE_ALLOWED, ...HANDOVER_ALLOWED, ...UTILITY_ALLOWED, ...HELD_ALLOWED, ...NOT_RELEVANT_ALLOWED, ...LOAN_REVIEW_ALLOWED,
  assign_expense: new Set(["idempotency_key", "transaction_id", "project_id", "category_id", "remember", "unshare"]),
  assign_expense_split: new Set(["idempotency_key", "transaction_id", "category_id", "shares"]),
  assign_expenses: new Set(["idempotency_key", "items"]),
  set_expense_category: new Set(["idempotency_key", "transaction_id", "category_id"]),
  create_manual_entry: new Set(["idempotency_key", "direction", "amount_minor", "doc_date", "payee", "project_id", "category_id", "method", "cheque_number"]), book_line: new Set(["idempotency_key", "transaction_id", "doc_date", "direction", "currency", "description", "legs", "project_id"]), create_journal_entry: new Set(["idempotency_key", "doc_date", "currency", "description", "reference", "legs"]), update_journal_entry: new Set(["idempotency_key", "journal_entry_id", "expected_version", "doc_date", "description", "reference", "legs", "reason"]), set_journal_entry_leg_project: new Set(["idempotency_key", "journal_entry_id", "expected_version", "leg_ordinal", "project_id", "reason"]), set_category_account: new Set(["idempotency_key", "category_id", "account_id"]),
  attach_document: new Set(["idempotency_key", "transaction_id", "document"]),
  create_project: new Set(["idempotency_key", "name", "status", "type", "budget_minor"]),
  update_project: new Set(["idempotency_key", "id", "name", "type", "budget_minor", "status"]),
  delete_project: new Set(["idempotency_key", "id"]),
  create_category: new Set(["idempotency_key", "name", "kind", "parent_id"]),
  create_projects: new Set(["idempotency_key", "items"]),
  create_categories: new Set(["idempotency_key", "items"]),
  sync_bank: new Set(["idempotency_key"]),
  hide_category: new Set(["idempotency_key", "category_id"]),
  set_category_pnl: new Set(["idempotency_key", "category_id", "excluded"]),
  set_overhead_project: new Set(["idempotency_key", "project_id"]),
  rename_company: new Set(["idempotency_key", "name"]),
  remove_member: new Set(["idempotency_key", "member_id"]),
  add_loan: new Set([
    "idempotency_key", "name", "principal", "annual_rate_percent", "term_months",
    "start_date", "payment", "escrow", "currency", "project_id",
    "kind", "interest_only_months", "amortization_months",
  ]),
  update_loan: new Set(["idempotency_key", "loan_id", "name", "principal", "annual_rate_percent", "term_months", "start_date", "payment", "escrow", "project_id", "status", "closed_on", "interest_category_id", "escrow_category_id", "principal_category_id", "fees_category_id", "kind", "interest_only_months", "amortization_months"]),
  attach_loan_payment: new Set(["idempotency_key", "transaction_id", "loan_id", "installments", "fees", "parts", "fees_category_id", "interest_category_id", "escrow_category_id", "principal_category_id"]),
  set_loan_rate: new Set(["idempotency_key", "loan_id", "effective_date", "annual_rate_percent"]),
  set_loan_index: new Set(["idempotency_key", "loan_id", "rate_index", "margin_percent"]),
  set_loan_refinance: new Set(["idempotency_key", "loan_id", "new_loan_id"]),
  set_index_rate: new Set(["idempotency_key", "rate_index", "effective_date", "annual_rate_percent"]),
  split_line: new Set(["idempotency_key", "transaction_id", "parts"]),
  set_line_pnl: new Set(["idempotency_key", "transaction_id", "in_pnl"]),
  set_lines_pnl: new Set(["idempotency_key", "items"]),
  set_invoice_paid: new Set(["idempotency_key", "transaction_id", "paid"]),
  link_invoice_payment: new Set(["idempotency_key", "invoice_id", "transaction_id"]),
  dismiss_invoice_match: new Set(["idempotency_key", "invoice_id", "transaction_id"]),
  detach_loan_payment: new Set(["idempotency_key", "transaction_id"]),
  set_loan_part_category: new Set(["idempotency_key", "transaction_ids", "part", "category_id"]),
  set_loan_category_from: new Set(["idempotency_key", "loan_id", "part", "effective_date", "category_id", "apply_to_existing"]),
  delete_loan: new Set(["idempotency_key", "loan_id"]),
  reorder_loans: new Set(["idempotency_key", "loan_ids"]),
  set_project_investment: new Set(["idempotency_key", "project_id", "currency", "purchase_minor", "arv_minor", "value_minor", "value_date", "units", "land_minor", "selling_cost_bp"]),
  set_category_rehab: new Set(["idempotency_key", "category_id", "rehab"]),
  remember_supplier_category: new Set(["idempotency_key", "transaction_id", "category_id"]),
  delete_category: new Set(["idempotency_key", "category_id"]),
  move_category_lines: new Set(["idempotency_key", "from_category_id", "into_category_id"]),
  set_company_currency: new Set(["idempotency_key", "currency"]),
  rename_category: new Set(["idempotency_key", "category_id", "name"]),
  set_category_group: new Set(["idempotency_key", "category_id", "group_name"]),
  set_category_parent: new Set(["idempotency_key", "category_id", "parent_id"]),
  create_project_group: new Set(["idempotency_key", "name"]),
  set_project_group: new Set(["idempotency_key", "project_id", "group_id"]),
  set_jev_mode: new Set(["idempotency_key", "enabled", "mode", "threshold"]),
  set_category_cash: new Set(["idempotency_key", "category_id", "in_cash"]),
  set_line_cash: new Set(["idempotency_key", "transaction_id", "in_cash"]),
  set_lines_cash: new Set(["idempotency_key", "items"]),
  set_cash_basis: new Set(["idempotency_key", "basis"]),
  set_line_recurring: new Set(["idempotency_key", "transaction_id", "recurring", "project_id"]),
  set_line_pace: new Set(["idempotency_key", "transaction_id", "pace", "project_id"]),
  set_line_usual_amount: new Set(["idempotency_key", "transaction_id", "amount", "project_id"]),
  answer_recurring_match: new Set(["idempotency_key", "direction", "party_id", "match_party_id", "same"]),
  reassign_recurring_charge: new Set(["idempotency_key", "direction", "party_id", "currency", "charge_project_id", "project_id", "category_id"]),
  undo_jev_prefill: new Set(["idempotency_key", "transaction_id"]),
  undo: new Set(["idempotency_key", "kind", "id"]),
  undo_batch: new Set(["idempotency_key", "batch_key"]),
};
// Any case is accepted; the database compares ids in lower case (FLOW-205).
export const UUID_TEXT = z.string().regex(UUID).transform((id) => id.toLowerCase());
export const IDEMPOTENCY_KEY = z.string().min(1).max(128);
// A batch key leaves room for ":" and a three-digit ordinal on each row key.
const BATCH_KEY = z.string().min(1).max(124);
export const assignSchema = z.object({
  idempotency_key: IDEMPOTENCY_KEY,
  transaction_id: UUID_TEXT,
  // Optional: a line under a kept-out category needs no project (the RPC checks it).
  project_id: UUID_TEXT.nullable().optional(),
  category_id: UUID_TEXT.optional(), unshare: z.boolean().optional(), // FLOW-150: a shared line keeps its category
  remember: z.boolean().optional(),
}).strict().refine((body) => body.category_id != null || body.unshare === true);
// A share is a whole percent (share) or, since FLOW-346, an exact amount_minor (cents).
const splitShareSchema = z.object({
  project_id: UUID_TEXT,
  share: z.number().int().min(1).max(100).optional(),
  amount_minor: z.number().int().min(1).max(99_999_999_999_999).optional(),
}).strict().refine((item) => (item.share === undefined) !== (item.amount_minor === undefined));
const SPLIT_SHARES = z.array(splitShareSchema).min(2).max(50);
// Projects are unique, and every share is one kind: whole percents that sum to 100, or exact
// amounts (the database checks that they sum to the line).
function sharesAreValid(shares: { project_id: string; share?: number; amount_minor?: number }[]): boolean {
  const seen = new Set<string>();
  let total = 0;
  for (const item of shares) {
    const id = item.project_id.toLowerCase();
    if (seen.has(id)) return false;
    seen.add(id);
    total += item.share ?? 0;
  }
  const amounts = shares.filter((item) => item.amount_minor !== undefined).length;
  if (amounts > 0) return amounts === shares.length;
  return total === 100;
}
export const assignExpenseSplitSchema = z.object({
  idempotency_key: IDEMPOTENCY_KEY,
  transaction_id: UUID_TEXT,
  category_id: UUID_TEXT.optional(),
  shares: SPLIT_SHARES,
}).strict().superRefine((body, ctx) => {
  if (!sharesAreValid(body.shares)) {
    ctx.addIssue({ code: z.ZodIssueCode.custom });
  }
});
export const categorySchema = z.object({
  idempotency_key: IDEMPOTENCY_KEY,
  transaction_id: UUID_TEXT,
  category_id: UUID_TEXT,
}).strict();
/** FLOW-858: every undo kind the server accepts; the undo tool's spec advertises this same list. */
export const UNDO_KINDS = ["review", "reassign", "project", "category", "category_hidden", "category_pnl", "loan", "loan_update", "loan_split", "overhead_project", "company", "line_split", "line_pnl", "loan_rate", "invoice_paid", "loan_detach", "loan_delete", "loan_order", "project_investment", "category_rehab", "supplier_category", "category_delete", "category_move", "company_currency", "tax_bracket", "land_account", "loan_closing_paid", "member_report", "category_name", "category_group", "category_parent", "project_group", "project_group_member", "jev_mode", "loan_index", "loan_refinance", "index_rate", "loan_part_category", "loan_category_from", "invite", "member_role", "member_remove", "category_cash", "line_cash", "cash_basis", "line_recurring", "line_pace", "line_amount", "recurring_match", "project_update", "project_delete", "invoice_link", "invoice_dismiss", "manual_entry", "document_attach", "project_forecast", "bank_accounts", "transfer_match", "book_line", "journal_entry", "journal_entry_update", "category_account", "account_create", "account_update", "account_archive", "account_restore", "account_merge", "prepaid_create", "prepaid_update", "prepaid_refund", "prepaid_end", "prepaid_delete", "books_closed", ...THREAD_UNDO_KINDS, ...END_DATE_UNDO_KINDS, ...HANDOVER_UNDO_KINDS, ...UTILITY_UNDO_KINDS, ...HELD_UNDO_KINDS, ...NOT_RELEVANT_UNDO_KINDS, ...LOAN_REVIEW_UNDO_KINDS] as const;

export const undoSchema = z.object({
  idempotency_key: IDEMPOTENCY_KEY,
  kind: z.enum(UNDO_KINDS),
  id: UUID_TEXT,
}).strict();
// Control characters, line/paragraph separators, every format character (zero-width,
// bidi marks and controls incl. U+061C, BOM, soft hyphen, tag characters) and blank
// fillers make two names look the same. ZWJ (U+200D) stays for emoji sequences.
// SQL private.name_has_hidden_char spells out the same set (migration 20261010160000).
const HIDDEN_CHARS = /[\p{Cc}\p{Zl}\p{Zp}\u034f\u115f\u1160\u3164\uffa0]|(?!\u200d)\p{Cf}/u;
// No-break and other wide spaces inside a name become a plain space (SQL private.plain_spaces).
const WIDE_SPACES = /[\u00a0\u1680\u2000-\u200a\u202f\u205f\u3000]/gu;
/** The validation message for a refused name, so a client knows to strip a pasted mark. */
const HIDDEN_NAME = "name has an invisible or control character";
function plainSpaces(name: string): string {
  return name.replace(WIDE_SPACES, " ");
}
// Same rule as private.company_name_problem: 2 to 100 code points after trim()
// (SQL private.trim_name strips the same whitespace) and no hidden character.
function companyNameIsValid(name: string): boolean {
  const points = Array.from(name);
  return points.length >= 2 && points.length <= 100;
}
export const renameCompanySchema = z.object({
  idempotency_key: IDEMPOTENCY_KEY,
  name: z.string().trim().transform(plainSpaces)
    .refine((name) => !HIDDEN_CHARS.test(name), { message: HIDDEN_NAME })
    .refine(companyNameIsValid),
}).strict();
export function visibleName(min: number, max: number) {
  return z.string().trim().min(min).max(max).transform(plainSpaces)
    .refine((name) => !HIDDEN_CHARS.test(name), { message: HIDDEN_NAME });
}
/** `validation`, naming the hidden-character rule when that is what failed. */
export function invalid(error: z.ZodError): ToolResult {
  return fail("validation", error.issues.some((issue) => issue.message === HIDDEN_NAME) ? HIDDEN_NAME : "validation");
}
/**
 * `validation` naming each failing field and why, as "field: reason" joined by "; " (FLOW-414:
 * the loan tools). The hidden-character rule keeps its own message.
 */
export function invalidFields(error: z.ZodError): ToolResult {
  if (error.issues.some((issue) => issue.message === HIDDEN_NAME)) return fail("validation", HIDDEN_NAME);
  const lines = error.issues.map((issue) => {
    if (issue.code === z.ZodIssueCode.unrecognized_keys) {
      return issue.keys.map((key) => `${shownKey([...issue.path, key].join("."))}: unknown field`).join("; ");
    }
    const field = issue.path.length > 0 ? issue.path.join(".") : "arguments";
    if (issue.code === z.ZodIssueCode.invalid_union) return `${field}: expected a number or text`;
    if (issue.code === z.ZodIssueCode.invalid_format) return `${field}: wrong format`;
    return `${field}: ${issue.message.replace(/^Invalid input: /, "")}`;
  });
  return fail("validation", [...new Set(lines)].join("; "));
}
const LOAN_NAME = visibleName(1, 80);
const LOAN_CURRENCY = z.string().regex(/^[A-Z]{3}$/);
const LOAN_KIND = z.enum(["amortizing", "interest_only", "balloon", "demand"]);
const LOAN_MONTHS = z.number().int().min(1).max(LOAN_TERM_MONTHS_MAX);
/**
 * The kind fields go together (decision 0132): interest_only_months only with interest_only,
 * amortization_months only with balloon, and a demand loan has no term, payment or escrow.
 */
function kindFieldsProblem(body: {
  kind?: LoanKind;
  term_months?: number;
  payment?: unknown;
  escrow?: unknown;
  interest_only_months?: number | null;
  amortization_months?: number | null;
}): { field: string; message: string } | null {
  const kind = body.kind ?? "amortizing";
  if (kind === "interest_only" && body.interest_only_months == null) {
    return { field: "interest_only_months", message: "required with kind interest_only" };
  }
  if (kind !== "interest_only" && body.interest_only_months != null) {
    return { field: "interest_only_months", message: "only with kind interest_only" };
  }
  if (kind === "balloon" && body.amortization_months == null) {
    return { field: "amortization_months", message: "required with kind balloon" };
  }
  if (kind !== "balloon" && body.amortization_months != null) {
    return { field: "amortization_months", message: "only with kind balloon" };
  }
  if (kind === "demand") {
    for (const field of ["term_months", "payment", "escrow"] as const) {
      if (body[field] !== undefined) return { field, message: "not with kind demand" };
    }
    return null;
  }
  return body.term_months === undefined ? { field: "term_months", message: "required unless kind is demand" } : null;
}
export const addLoanSchema = z.object({
  idempotency_key: IDEMPOTENCY_KEY,
  name: LOAN_NAME,
  principal: z.union([z.number(), z.string()]),
  annual_rate_percent: z.union([z.number(), z.string()]),
  // Required unless kind is demand, which has none.
  term_months: LOAN_MONTHS.optional(),
  start_date: z.string().regex(DATE),
  payment: z.union([z.number(), z.string()]).optional(),
  escrow: z.union([z.number(), z.string()]).optional(),
  currency: LOAN_CURRENCY.optional(),
  project_id: UUID_TEXT.optional(),
  kind: LOAN_KIND.optional(),
  interest_only_months: LOAN_MONTHS.optional(),
  amortization_months: LOAN_MONTHS.optional(),
}).strict().superRefine((body, ctx) => {
  const problem = kindFieldsProblem(body);
  if (problem != null) ctx.addIssue({ code: z.ZodIssueCode.custom, path: [problem.field], message: problem.message });
});
export const updateLoanSchema = z.object({
  idempotency_key: IDEMPOTENCY_KEY,
  loan_id: UUID_TEXT,
  name: LOAN_NAME.optional(),
  principal: z.union([z.number(), z.string()]).optional(),
  annual_rate_percent: z.union([z.number(), z.string()]).optional(),
  term_months: z.number().int().min(1).max(LOAN_TERM_MONTHS_MAX).optional(),
  start_date: z.string().regex(DATE).optional(),
  payment: z.union([z.number(), z.string()]).optional(),
  escrow: z.union([z.number(), z.string()]).optional(),
  // null clears the project, an absent key leaves it.
  project_id: UUID_TEXT.nullable().optional(),
  status: z.enum(["open", "paid_off", "closed"]).optional(),
  // null clears the date (status open does too), an absent key leaves it.
  closed_on: z.string().regex(DATE).nullable().optional(),
  // A part's own category; null goes back to the default, an absent key leaves it.
  interest_category_id: UUID_TEXT.nullable().optional(),
  escrow_category_id: UUID_TEXT.nullable().optional(),
  principal_category_id: UUID_TEXT.nullable().optional(),
  fees_category_id: UUID_TEXT.nullable().optional(),
  // The kind and its own field (decision 0132). A kind change clears the other kind's field;
  // demand also clears the term, payment and escrow.
  kind: LOAN_KIND.optional(),
  interest_only_months: LOAN_MONTHS.optional(),
  amortization_months: LOAN_MONTHS.optional(),
}).strict().superRefine((body, ctx) => {
  const issue = (field: string, message: string) => ctx.addIssue({ code: z.ZodIssueCode.custom, path: [field], message });
  if (body.interest_only_months !== undefined && body.kind !== undefined && body.kind !== "interest_only") {
    issue("interest_only_months", "only with kind interest_only");
  }
  if (body.amortization_months !== undefined && body.kind !== undefined && body.kind !== "balloon") {
    issue("amortization_months", "only with kind balloon");
  }
  if (body.kind === "interest_only" && body.interest_only_months === undefined) issue("interest_only_months", "required with kind interest_only");
  if (body.kind === "balloon" && body.amortization_months === undefined) issue("amortization_months", "required with kind balloon");
  if (body.kind === "demand") {
    for (const field of ["term_months", "payment", "escrow"] as const) {
      if (body[field] !== undefined) issue(field, "not with kind demand");
    }
  }
});
export const setLoanRateSchema = z.object({
  idempotency_key: IDEMPOTENCY_KEY,
  loan_id: UUID_TEXT,
  effective_date: z.string().regex(DATE),
  // null removes the rate row for that date.
  annual_rate_percent: z.union([z.number(), z.string()]).nullable(),
}).strict();
/** FLOW-137 (decision 0160): the indexes a loan's rate can follow. */
export const RATE_INDEXES = ["il_prime"] as const;
export const setLoanIndexSchema = z.object({
  idempotency_key: IDEMPOTENCY_KEY,
  loan_id: UUID_TEXT,
  // null with a null margin unlinks the loan.
  rate_index: z.enum(RATE_INDEXES).nullable(),
  margin_percent: z.union([z.number(), z.string()]).nullable(),
}).strict();
export const setLoanRefinanceSchema = z.object({
  idempotency_key: IDEMPOTENCY_KEY,
  loan_id: UUID_TEXT,
  // null clears the link.
  new_loan_id: UUID_TEXT.nullable(),
}).strict();
export const setIndexRateSchema = z.object({
  idempotency_key: IDEMPOTENCY_KEY,
  rate_index: z.enum(RATE_INDEXES),
  effective_date: z.string().regex(DATE),
  annual_rate_percent: z.union([z.number(), z.string()]),
}).strict();
const LOAN_MONEY = z.union([z.number(), z.string()]);
/** Installments one payment may cover (decision 0130). */
const LOAN_INSTALLMENTS_MAX = 12;
export const attachLoanSchema = z.object({
  idempotency_key: IDEMPOTENCY_KEY,
  transaction_id: UUID_TEXT,
  loan_id: UUID_TEXT,
  installments: z.number().int().min(1).max(LOAN_INSTALLMENTS_MAX).optional(),
  fees: LOAN_MONEY.optional(),
  // The exact split, used as given. It cannot be combined with installments or fees.
  parts: z.object({
    interest: LOAN_MONEY,
    escrow: LOAN_MONEY,
    principal: LOAN_MONEY,
    fees: LOAN_MONEY.optional(),
  }).strict().optional(),
  // This payment's fees category; only with fees (top-level or in parts).
  fees_category_id: UUID_TEXT.optional(),
  // This payment's category for the other parts (FLOW-148); else the switch in force on the
  // line's date, the loan's, or the default.
  interest_category_id: UUID_TEXT.optional(),
  escrow_category_id: UUID_TEXT.optional(),
  principal_category_id: UUID_TEXT.optional(),
}).strict().superRefine((body, ctx) => {
  if (body.parts !== undefined && (body.installments !== undefined || body.fees !== undefined)) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["parts"], message: "not with installments or fees" });
  }
  if (body.fees_category_id !== undefined && body.fees === undefined && body.parts?.fees === undefined) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["fees_category_id"], message: "only with fees" });
  }
});
// FLOW-445: the project type is free text, at most 40 characters, with the name's character rule.
const projectType = z.string().trim().max(40).transform(plainSpaces)
  .refine((type) => !HIDDEN_CHARS.test(type), { message: HIDDEN_NAME });
// A budget is whole minor units of the company currency; null clears it (update only).
const projectBudget = z.number().int().min(0).max(Number.MAX_SAFE_INTEGER);
export const createProjectSchema = z.object({
  idempotency_key: IDEMPOTENCY_KEY,
  name: visibleName(2, 120),
  status: z.enum(["active", "finished"]).optional(),
  type: projectType.optional(),
  budget_minor: projectBudget.nullable().optional(),
}).strict();
export const updateProjectSchema = z.object({
  idempotency_key: IDEMPOTENCY_KEY,
  id: UUID_TEXT,
  name: visibleName(2, 120).optional(),
  type: projectType.nullable().optional(),
  budget_minor: projectBudget.nullable().optional(),
  status: z.enum(["active", "finished"]).optional(),
}).strict().superRefine((body, ctx) => {
  if (!["name", "type", "budget_minor", "status"].some((key) => body[key as keyof typeof body] !== undefined)) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, message: "nothing to change" });
  }
});
export const deleteProjectSchema = z.object({
  idempotency_key: IDEMPOTENCY_KEY,
  id: UUID_TEXT,
}).strict();
export const createCategorySchema = z.object({
  idempotency_key: IDEMPOTENCY_KEY,
  name: visibleName(2, 120),
  kind: z.enum(["expense", "income"]),
  parent_id: UUID_TEXT.nullable().optional(),
}).strict();
// A setup batch: up to 100 rows, a name at most once (per kind for categories).
const PROJECT_ROW = z.object({
  name: visibleName(2, 120),
  status: z.enum(["active", "finished"]).optional(),
}).strict();
const CATEGORY_ROW = z.object({
  name: visibleName(2, 120),
  kind: z.enum(["expense", "income"]),
  parent_id: UUID_TEXT.nullable().optional(),
}).strict();
function uniqueRows<T>(keyOf: (row: T) => string) {
  return (body: { items: T[] }, ctx: z.RefinementCtx) => {
    const seen = new Set<string>();
    for (const item of body.items) {
      const key = keyOf(item);
      if (seen.has(key)) {
        ctx.addIssue({ code: z.ZodIssueCode.custom });
        return;
      }
      seen.add(key);
    }
  };
}
export const createProjectsSchema = z.object({
  idempotency_key: BATCH_KEY,
  items: z.array(PROJECT_ROW).min(1).max(100),
}).strict().superRefine(uniqueRows<z.infer<typeof PROJECT_ROW>>((row) => row.name));
export const createCategoriesSchema = z.object({
  idempotency_key: BATCH_KEY,
  items: z.array(CATEGORY_ROW).min(1).max(100),
}).strict().superRefine(uniqueRows<z.infer<typeof CATEGORY_ROW>>((row) => `${row.kind}|${row.name}`));
export const syncBankSchema = z.object({
  idempotency_key: IDEMPOTENCY_KEY,
}).strict();
export const hideCategorySchema = z.object({
  idempotency_key: IDEMPOTENCY_KEY,
  category_id: UUID_TEXT,
}).strict();
export const setCategoryPnlSchema = z.object({
  idempotency_key: IDEMPOTENCY_KEY,
  category_id: UUID_TEXT,
  excluded: z.boolean(),
}).strict();
export const setOverheadProjectSchema = z.object({
  idempotency_key: IDEMPOTENCY_KEY,
  project_id: UUID_TEXT.nullable(),
}).strict();
const batchItemSchema = z.object({
  transaction_id: UUID_TEXT,
  project_id: UUID_TEXT.optional(),
  category_id: UUID_TEXT.optional(),
  remember: z.boolean().optional(),
  unshare: z.boolean().optional(),
  shares: SPLIT_SHARES.optional(),
  parts: z.array(linePartSchema).optional(),
}).strict().superRefine((item, ctx) => {
  if (item.parts != null) {
    // A split_line row takes only transaction_id and parts[] (FLOW-312).
    if (
      item.shares != null || item.project_id != null || item.category_id != null || item.remember != null || item.unshare != null
    ) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, message: "a parts row takes only transaction_id and parts" });
      return;
    }
    const problem = linePartsProblem(item.parts);
    if (problem != null) ctx.addIssue({ code: z.ZodIssueCode.custom, message: problem, path: ["parts"] });
    return;
  }
  if (item.shares != null) {
    // A split row names its projects in shares[]; category_id is optional like assign_expense_split.
    if (item.project_id != null || item.remember != null || item.unshare != null || !sharesAreValid(item.shares)) {
      ctx.addIssue({ code: z.ZodIssueCode.custom });
    }
    return;
  }
  if (item.project_id == null && item.category_id == null) {
    ctx.addIssue({ code: z.ZodIssueCode.custom });
  }
  // FLOW-150: unshare moves a shared line to its row's one project, keeping its category.
  if (item.project_id != null ? item.category_id == null && item.unshare !== true : item.unshare === true) {
    ctx.addIssue({ code: z.ZodIssueCode.custom });
  }
  // remember saves a project for the supplier, so a category-only row can't take it (FLOW-205).
  if (item.project_id == null && item.remember === true) {
    ctx.addIssue({ code: z.ZodIssueCode.custom });
  }
});
export const assignExpensesSchema = z.object({
  idempotency_key: BATCH_KEY,
  items: z.array(batchItemSchema).min(1).max(200),
}).strict().superRefine((body, ctx) => {
  const seen = new Set<string>();
  for (const item of body.items) {
    if (seen.has(item.transaction_id)) {
      ctx.addIssue({ code: z.ZodIssueCode.custom });
      return;
    }
    seen.add(item.transaction_id);
  }
});
// in_pnl false takes the line out of the P&L, true counts it, null follows its category.
export const setLinePnlSchema = z.object({
  idempotency_key: IDEMPOTENCY_KEY,
  transaction_id: UUID_TEXT,
  in_pnl: z.boolean().nullable(),
}).strict();
export const setLinesPnlSchema = z.object({
  idempotency_key: BATCH_KEY,
  items: z.array(z.object({
    transaction_id: UUID_TEXT,
    in_pnl: z.boolean().nullable(),
  }).strict()).min(1).max(200),
}).strict().superRefine((body, ctx) => {
  const seen = new Set<string>();
  for (const item of body.items) {
    if (seen.has(item.transaction_id)) {
      ctx.addIssue({ code: z.ZodIssueCode.custom });
      return;
    }
    seen.add(item.transaction_id);
  }
});
// FLOW-413 (decision 0168). in_cash false takes the line out of the cash view, true keeps it in, null follows its category.
export const setCategoryCashSchema = z.object({
  idempotency_key: IDEMPOTENCY_KEY,
  category_id: UUID_TEXT,
  in_cash: z.boolean(),
}).strict();
export const setLineCashSchema = z.object({
  idempotency_key: IDEMPOTENCY_KEY,
  transaction_id: UUID_TEXT,
  in_cash: z.boolean().nullable(),
}).strict();
export const setLinesCashSchema = z.object({
  idempotency_key: BATCH_KEY,
  items: z.array(z.object({
    transaction_id: UUID_TEXT,
    in_cash: z.boolean().nullable(),
  }).strict()).min(1).max(200),
}).strict().superRefine((body, ctx) => {
  const seen = new Set<string>();
  for (const item of body.items) {
    if (seen.has(item.transaction_id)) {
      ctx.addIssue({ code: z.ZodIssueCode.custom });
      return;
    }
    seen.add(item.transaction_id);
  }
});
// FLOW-103: paid counts a line in its payment month, invoice in its document month.
// FLOW-415 (decision 0172). true marks the line's supplier or customer recurring, false not, null leaves it to the rule.
export const setLineRecurringSchema = z.object({
  idempotency_key: IDEMPOTENCY_KEY,
  transaction_id: UUID_TEXT,
  recurring: z.boolean().nullable(),
  project_id: UUID_TEXT.optional(),
}).strict();
export const setLinePaceSchema = z.object({
  idempotency_key: IDEMPOTENCY_KEY,
  transaction_id: UUID_TEXT,
  pace: z.enum(["month", "2months", "quarter", "year"]).nullable(),
  project_id: UUID_TEXT.optional(),
}).strict();
// Decision 0189: the owner's usual amount for a line's charge, in major units (null: back to computed).
export const setLineUsualAmountSchema = z.object({
  idempotency_key: IDEMPOTENCY_KEY,
  transaction_id: UUID_TEXT,
  amount: z.union([z.number(), z.string()]).nullable(),
  project_id: UUID_TEXT.optional(),
}).strict();
// FLOW-430: the user's answer to a suggested match for a late recurring bill.
export const answerRecurringMatchSchema = z.object({
  idempotency_key: IDEMPOTENCY_KEY,
  direction: z.enum(["expense", "income"]),
  party_id: UUID_TEXT,
  match_party_id: UUID_TEXT,
  same: z.boolean().nullable(),
}).strict();
export const reassignRecurringChargeSchema = z.object({
  idempotency_key: IDEMPOTENCY_KEY,
  direction: z.enum(["expense", "income"]),
  party_id: UUID_TEXT,
  currency: z.string().regex(/^[A-Z]{3}$/),
  charge_project_id: UUID_TEXT.optional(),
  project_id: UUID_TEXT.optional(),
  category_id: UUID_TEXT.optional(),
}).strict().refine((value) => value.project_id != null || value.category_id != null);
export const setCashBasisSchema = z.object({
  idempotency_key: IDEMPOTENCY_KEY,
  basis: z.enum(["paid", "invoice"]),
}).strict();
export const invoiceBankWriteSchema = z.object({
  idempotency_key: IDEMPOTENCY_KEY,
  invoice_id: UUID_TEXT,
  transaction_id: UUID_TEXT,
}).strict();
export const setInvoicePaidSchema = z.object({
  idempotency_key: IDEMPOTENCY_KEY,
  transaction_id: UUID_TEXT,
  paid: z.boolean(),
}).strict();
export const undoJevPrefillSchema = z.object({
  idempotency_key: IDEMPOTENCY_KEY,
  transaction_id: UUID_TEXT,
}).strict();
export const setCategoryRehabSchema = z.object({
  idempotency_key: IDEMPOTENCY_KEY,
  category_id: UUID_TEXT,
  rehab: z.boolean().nullable(),
}).strict();
// FLOW-965 (decision 0216): file the supplier's next lines in this line's category.
export const rememberSupplierCategorySchema = z.object({
  idempotency_key: IDEMPOTENCY_KEY,
  transaction_id: UUID_TEXT,
  category_id: UUID_TEXT,
}).strict();
export const deleteCategorySchema = z.object({
  idempotency_key: IDEMPOTENCY_KEY,
  category_id: UUID_TEXT,
}).strict();
export const moveCategoryLinesSchema = z.object({
  idempotency_key: IDEMPOTENCY_KEY,
  from_category_id: UUID_TEXT,
  into_category_id: UUID_TEXT,
}).strict();
export const renameCategorySchema = z.object({
  idempotency_key: IDEMPOTENCY_KEY,
  category_id: UUID_TEXT,
  name: visibleName(2, 120),
}).strict();
export const setJevModeSchema = z.object({
  idempotency_key: IDEMPOTENCY_KEY,
  enabled: z.boolean(),
  mode: z.enum(["off", "shadow", "auto"]).optional(),
  threshold: z.number().min(0.5).max(1).optional(),
}).strict();
export const setCategoryGroupSchema = z.object({
  idempotency_key: IDEMPOTENCY_KEY,
  category_id: UUID_TEXT,
  group_name: z.string().trim().max(40).transform(plainSpaces)
    .refine((name) => !HIDDEN_CHARS.test(name), { message: HIDDEN_NAME }).nullable(),
}).strict();
export const setCategoryParentSchema = z.object({
  idempotency_key: IDEMPOTENCY_KEY,
  category_id: UUID_TEXT,
  parent_id: UUID_TEXT.nullable(),
}).strict();
// FLOW-406 server 2: project groups (decision 0164). Names follow create_project.
export const createProjectGroupSchema = z.object({
  idempotency_key: IDEMPOTENCY_KEY,
  name: visibleName(2, 120),
}).strict();
export const setProjectGroupSchema = z.object({
  idempotency_key: IDEMPOTENCY_KEY,
  project_id: UUID_TEXT,
  group_id: UUID_TEXT.nullable(),
}).strict();
export const setCompanyCurrencySchema = z.object({
  idempotency_key: IDEMPOTENCY_KEY,
  currency: z.string().regex(/^[A-Z]{3}$/),
}).strict();
export const undoBatchSchema = z.object({
  idempotency_key: BATCH_KEY,
  batch_key: UUID_TEXT,
}).strict();
