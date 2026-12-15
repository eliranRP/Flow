// The live smoke's write guard: which requests may go through. Everything else is aborted.

// Every read RPC the app calls: the functions the migrations define as `stable` (a promise not to
// change the database). scripts/smoke-allow-rpcs.test.mjs fails when the app calls a stable RPC that is
// missing here, or when a volatile one is listed, so a new screen read cannot turn the smoke red.
export const readRpcs = new Set([
  "cash_month_lines",
  "cash_months",
  "cash_month_to_day",
  "cash_year_months",
  "cash_years",
  "company_forecast",
  "company_next_month_inputs",
  "expected_months",
  "get_account_lines",
  "get_breakdown",
  "get_breakdown_lines",
  "get_pnl_statement",
  "get_dashboard",
  "get_home",
  "get_line_journal",
  "get_line_journal_copies",
  "get_line_journal_suggestion",
  "list_jev_bookings",
  "mcp_accounts",
  "mcp_balance_sheet",
  "get_line_meta",
  "get_line_split",
  "get_loan_split",
  "get_profit_months",
  "get_project",
  "get_property_returns",
  "get_member_report",
  "get_member_projection_inputs",
  "get_property_return_lines",
  "get_setup_suggestions",
  "get_transaction",
  "jev_key_status",
  "get_notification_prefs",
  "jev_suggestions",
  "list_auto_assigned_today",
  "forecast_overrides_for",
  "company_forecast_edits_for",
  "list_categories",
  "loan_outlooks",
  "list_my_companies",
  "list_my_push_devices",
  "list_project_category",
  "list_project_groups",
  "list_review_page",
  "list_team",
  "list_transfer_matches",
  "count_transfer_matches",
  // FLOW-1135: utility refunds, Home's row and the screens (reads only).
  "count_utility_refunds",
  "list_utility_income",
  "list_utility_refunds",
  "list_utility_payers",
  "list_unpaid",
  "mcp_company_loan_currency",
  "mcp_loan_payments",
  "missing_bills",
  "month_forecast",
  "my_invites",
  "party_charges",
  "payment_recurring",
  "project_forecast",
  "receipt_match",
  "project_cash_month_lines",
  "project_cash_months",
  "project_category_months",
  "project_waiting",
  "projects_cash_month",
  "recurring_amount_changes",
  "recurring_changes",
  "recurring_party_line",
  "recurring_schedule",
  "project_recurring_changes",
  "recurring_this_month",
  "receipt_match",
  "review_anomalies",
  "search_transactions",
  "weekly_summary",
  "get_transaction_thread",
  "transaction_thread_counts",
]);

export function rpcName(url: string): string | null {
  return /\/rest\/v1\/rpc\/([a-z0-9_]+)/.exec(url)?.[1] ?? null;
}

function parsed(url: string): URL | null {
  try {
    return new URL(url);
  } catch {
    return null;
  }
}

/**
 * True when the request reads only. GET, HEAD and OPTIONS go anywhere. On the Supabase host
 * (`supabaseUrl`'s origin, so a look-alike path on another host is not trusted) these POSTs
 * also read: the token refresh, the flow-mcp status call and the read RPCs above. The auth
 * user read is GET only, and every other `/auth/v1/` path, signup and admin included, is a write.
 */
export function isReadRequest(method: string, url: string, supabaseUrl: string): boolean {
  const target = parsed(url);
  const supabase = parsed(supabaseUrl);
  const onSupabase = target != null && supabase != null && target.origin === supabase.origin;
  const path = target?.pathname ?? "";
  if (path.includes("/auth/v1/")) {
    if (!onSupabase) return false;
    const user = path.endsWith("/auth/v1/user");
    const token = path.endsWith("/auth/v1/token");
    if (!user && !token) return false;
    if (method === "OPTIONS" || method === "HEAD") return true;
    if (user) return method === "GET";
    return method === "POST";
  }
  if (method === "GET" || method === "HEAD" || method === "OPTIONS") return true;
  if (method !== "POST" || !onSupabase) return false;
  if (/\/functions\/v1\/flow-mcp\/status$/.test(path)) return true;
  const rpc = rpcName(url);
  return rpc != null && readRpcs.has(rpc);
}
