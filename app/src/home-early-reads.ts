import type { QueryClient } from "@tanstack/react-query";
import { CASH_MONTHS } from "./cash";
import { homeMonthKey } from "./home-month";
import { getSupabase } from "./lib/supabase";
import { preloadReadSchemas } from "./load-read-schemas";
import { monthForecastQueryOptions } from "./month-forecast-query";
import { defaultPeriod } from "./period";
import { israelToday } from "./ui/date-math";
import { dashboardQueryOptions } from "./use-books";
import { cashLinesQueryOptions, cashMonthsQueryOptions, HOME_LINES_PAGE } from "./use-cash";

/**
 * FLOW-1115: a cold start on Home sends the two reads its figures wait on (the four cash months and the
 * P&L) before React draws the first frame, instead of once Home mounts. On the FLOW-804 phone the first
 * render takes about half a second after the code arrives, and the reads waited for it. Home's queries
 * use the same keys, so they pick these reads up instead of sending their own. Only with a session (a
 * signed-out start reads nothing) and only on Home itself, not in a preview (`?preview=`).
 *
 * FLOW-1353 (owner, 2026-11-29: "Start them at boot, measure"; replaces FLOW-1019's wait for first paint and an idle
 * callback): on the current month the month forecast starts with those two reads (it needs only the month), and the
 * two 20-line activity lists start as soon as the month's base currency is known: at once from a kept
 * `cash_months`, else when the fresh one answers. A cold Home sends each once: the screen's queries share these keys.
 */
export function startHomeReads(client: QueryClient, location: { pathname: string; search: string }): void {
  if (location.pathname !== "/" || new URLSearchParams(location.search).has("preview")) return;
  const supabase = getSupabase();
  if (!supabase) return;
  void supabase.auth.getSession().then(({ data }) => {
    if (data.session == null) return;
    // FLOW-1273: the schemas' chunk goes out with the reads (one shared fetch), so it is there when the first answer is parsed.
    preloadReadSchemas();
    const months = cashMonthsQueryOptions("off", CASH_MONTHS);
    const kept = client.getQueryData<{ base_currency?: unknown }>(months.queryKey)?.base_currency;
    const fresh = client.query(months);
    fresh.catch(() => undefined);
    client.query(dashboardQueryOptions("off", defaultPeriod())).catch(() => undefined);
    // Another month (`?month=`) is not the forecast's or the lists' current one: Home reads those itself.
    const today = israelToday();
    const current = today.slice(0, 7);
    if (homeMonthKey(location.search, today, null, true) !== current) return;
    client.query(monthForecastQueryOptions("off", current)).catch(() => undefined);
    const startLines = (base: unknown) => {
      if (typeof base !== "string") return;
      for (const side of ["in", "out"] as const) {
        client.infiniteQuery(cashLinesQueryOptions("off", current, side, base, null, HOME_LINES_PAGE)).catch(() => undefined);
      }
    };
    if (kept != null) startLines(kept);
    else void fresh.then((answer) => { startLines(answer?.base_currency); }, () => undefined);
  }, () => undefined);
}
