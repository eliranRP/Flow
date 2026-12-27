/**
 * FLOW-1344: at most MAX_REST_IN_FLIGHT Supabase REST/RPC reads at once. The 0.5 GB database
 * runs out of memory when a cold Home wakes every PostgREST backend together (FLOW-1300), so the
 * reads wait their turn here, first in, first out. Only `/rest/v1/` reads are capped: auth (token refresh),
 * storage, edge functions and realtime go straight through, so a refresh never waits behind reads.
 * FLOW-1348: a write skips the queue and the time limit, so a save made while a cold Home drains is not delayed and
 * is never cut off client-side (it could commit while the screen says "not saved"). The safe side is the write side:
 * only a GET or HEAD, or a POST to `/rpc/<name>` with <name> in READ_RPCS (the STABLE/IMMUTABLE functions the app
 * calls), is a read; every other method (POST to a table, PATCH, PUT, DELETE) and every other RPC is a write, so an
 * RPC missing from READ_RPCS can only lose the queue, never be aborted. read-cap-rpcs.test.ts checks every
 * `rpc` call by name in app/src against the volatility in supabase/migrations, so a new RPC cannot drift.
 * A slot is held until the fetch promise settles (the response headers arrive), not until the body
 * is read, and also when `run` throws. An aborted request that is still queued leaves the queue and
 * rejects with the signal's reason (an AbortError unless abort() was given another) without being
 * sent. A request with no answer REQUEST_TIMEOUT_MS after it was sent (above the database's 8 s statement_timeout)
 * is aborted, so fetch rejects with a TimeoutError and its slot is free again. The cap never retries (postgrest-js may re-send a timed-out GET). supabase-js
 * passes (url, init), so the signal is init's. Wrap this inside withCompanyHeader, so the company header is
 * fixed when a request is issued, not when it is sent.
 * FLOW-1346: a read carrying the PRIORITY_HEADER goes ahead of every queued normal read (first in, first out within each
 * lane); it never pre-empts a request already sent. The cap removes the header before sending, so it never reaches the server.
 */
export const MAX_REST_IN_FLIGHT = 4;
export const REQUEST_TIMEOUT_MS = 15_000;
export const PRIORITY_HEADER = "x-flow-priority";

export const READ_RPCS: ReadonlySet<string> = new Set(
  (
    "cash_month_lines cash_month_to_day cash_months cash_year_months cash_years company_forecast " +
    "count_transfer_matches count_utility_refunds forecast_overrides_for get_account_lines get_breakdown " +
    "get_breakdown_lines get_dashboard get_home get_line_journal get_line_journal_copies " +
    "get_line_journal_suggestion get_line_meta get_line_split get_loan_split get_member_projection_inputs " +
    "get_member_report get_notification_prefs get_pnl_statement get_profit_months get_project " +
    "get_property_return_lines get_property_returns get_setup_suggestions get_transaction get_transaction_thread " +
    "jev_key_status jev_suggestions list_auto_assigned_today list_categories list_jev_bookings list_my_companies " +
    "list_my_push_devices list_project_category list_project_groups list_review_page list_team " +
    "list_transfer_matches list_unpaid list_utility_income list_utility_payers list_utility_refunds loan_outlooks " +
    "mcp_accounts mcp_balance_sheet mcp_company_loan_currency mcp_loan_payments missing_bills month_forecast " +
    "my_invites party_charges payment_recurring project_cash_month_lines project_cash_months " +
    "project_category_months project_forecast project_recurring_changes project_waiting projects_cash_month " +
    "receipt_match recurring_amount_changes recurring_changes recurring_changes_both recurring_party_line recurring_schedule review_anomalies search_transactions " +
    "transaction_thread_counts weekly_summary"
  ).split(" "),
);
const RPC_NAME = /\/rpc\/([a-z_0-9]+)/;

export function withReadCap(
  run: typeof fetch,
  max = MAX_REST_IN_FLIGHT,
  timeoutMs = REQUEST_TIMEOUT_MS,
): typeof fetch {
  let active = 0;
  const waiting: Array<() => void> = [];
  const front: Array<() => void> = [];
  const release = (): void => {
    const next = front.shift() ?? waiting.shift();
    if (next) next();
    else active--;
  };
  // Sends one request in the slot it holds. The slot comes back when it ends: an answer, an error, an abort (fetch
  // rejects when the signal aborts) or the time limit, which aborts it too.
  const send = (
    input: RequestInfo | URL,
    init?: RequestInit,
  ): Promise<Response> => {
    const ac = new AbortController();
    const signal = init?.signal;
    const forward = (): void => {
      ac.abort(signal?.reason);
    };
    if (signal?.aborted) forward();
    else signal?.addEventListener("abort", forward, { once: true });
    const timer = setTimeout(() => {
      ac.abort(new DOMException("Request timed out", "TimeoutError"));
    }, timeoutMs);
    return new Promise<Response>((r) => {
      r(run(input, { ...init, signal: ac.signal }));
    }).finally(() => {
      clearTimeout(timer);
      signal?.removeEventListener("abort", forward);
      release();
    });
  };
  return (input, first) => {
    let init = first;
    const marked = init?.headers != null && new Headers(init.headers).has(PRIORITY_HEADER);
    if (marked) {
      const headers = new Headers(init?.headers);
      headers.delete(PRIORITY_HEADER);
      init = { ...init, headers };
    }
    const url = (input as string | URL).toString();
    const method = init?.method ?? "GET";
    const rpc = method === "POST" ? RPC_NAME.exec(url)?.[1] : undefined;
    const read =
      method === "GET" ||
      method === "HEAD" ||
      (rpc !== undefined && READ_RPCS.has(rpc));
    if (!url.includes("/rest/v1/") || !read) return run(input, init);
    if (active < max) {
      active++;
      return send(input, init);
    }
    const signal = init?.signal;
    return new Promise<Response>((resolve, reject) => {
      const turn = (): void => {
        signal?.removeEventListener("abort", leave);
        send(input, init).then(resolve, reject);
      };
      const leave = (): void => {
        const lane = marked ? front : waiting;
        const at = lane.indexOf(turn);
        if (at >= 0) lane.splice(at, 1);
        reject(signal?.reason as Error);
      };
      if (signal?.aborted) leave();
      else {
        signal?.addEventListener("abort", leave, { once: true });
        (marked ? front : waiting).push(turn);
      }
    });
  };
}
