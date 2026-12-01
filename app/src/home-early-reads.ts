import type { QueryClient } from "@tanstack/react-query";
import { CASH_MONTHS } from "./cash";
import { missingBillsQueryOptions, recurringChangesQueryOptions } from "./forecast";
import { homeMonthKey } from "./home-month";
import { jevBookingsQueryOptions } from "./jev-booking-count";
import { shownCompanyFor } from "./lib/company-header";
import { getSupabase } from "./lib/supabase";
import { preloadReadSchemas } from "./load-read-schemas";
import { monthForecastQueryOptions } from "./month-forecast-query";
import { defaultPeriod, shiftMonthKey } from "./period";
import { readyClient } from "./ready-client";
import { recurringScheduleQueryOptions } from "./recurring-schedule";
import { liveTeamApi } from "./team-api";
import { myCompaniesQueryOptions } from "./team-queries";
import { transferMatchCountQueryOptions } from "./transfer-match-count";
import { israelToday } from "./ui/date-math";
import { dashboardQueryOptions, unpaidQueryOptions } from "./use-books";
import { cashLinesQueryOptions, cashMonthsQueryOptions, HOME_LINES_PAGE } from "./use-cash";
import { cashToDayQueryOptions } from "./use-cash-to-day";
import { utilityRefundCountQueryOptions } from "./utility-refund-count";

/**
 * FLOW-1115: a cold start on Home sends the two reads its figures wait on (the four cash months and the
 * P&L) before React draws the first frame, instead of once Home mounts. On the FLOW-804 phone the first
 * render takes about half a second after the code arrives, and the reads waited for it. Home's queries
 * use the same keys, so they pick these reads up instead of sending their own. Only with a session (a
 * signed-out start reads nothing) and only on Home itself, not in a preview (`?preview=`).
 *
 * FLOW-1353 (owner, 2026-11-29: "Start them at boot, measure"; replaces FLOW-1019's wait for first paint and an idle
 * callback): on the current month the month forecast starts with those two reads (it needs only the month), and so do
 * the two 20-line activity lists. FLOW-1362: the lists no longer wait for the books currency (the kept put-back lands
 * about 300 ms after the first render, so they waited for the fresh `cash_months`): they are keyed on the books
 * currency, which the server defaults to. A cold Home sends each once: the screen's queries share these keys.
 *
 * FLOW-1364 (owner, 2026-11-30: "Try it, measure"): the attention reads that need nothing else start behind those, so the read slots
 * do not sit idle until Home's first render (about half a second, longer on the FLOW-804 phone) and then take about 13 reads at once.
 * Each uses its screen hook's own options builder (same key, same read): Home's hook picks the boot read up, one request each.
 * The ones Home reads whatever the month (unpaid, recurring changes, the two counts, Jev's bookings, the company list) start on any
 * month; the ones it reads on the current month only (missing bills, the recurring schedule, the same-day cash) on the current month.
 * Not started here: anything that needs what is known only once Home mounts (a `?preview=` flag: the start returns above, so no
 * boot read is for a preview), and a month other than the current one for the current-month reads. No read depends on the viewer
 * role (`list_my_companies` is what answers it, and it starts here). `cash_years` (the month picker's earliest month) stays after
 * first paint (FLOW-1346), and the weekly summary card is its own chunk.
 *
 * FLOW-1367: `list_my_companies` goes right behind the figures, the forecast and the lists (it was last), so the role leaves "loading" sooner.
 * A phone that knows no company for the user starts only `get_dashboard` and `list_my_companies`: that user is sent to /setup/welcome.
 */
export function startHomeReads(client: QueryClient, location: { pathname: string; search: string }): void {
  if (location.pathname !== "/" || new URLSearchParams(location.search).has("preview")) return;
  const supabase = getSupabase();
  if (!supabase) return;
  void supabase.auth.getSession().then(({ data }) => {
    if (data.session == null) return;
    // FLOW-1273: the schemas' chunk goes out with the reads (one shared fetch), so it is there when the first answer is parsed.
    preloadReadSchemas();
    const start = (read: Promise<unknown>) => { read.catch(() => undefined); };
    const userId = (data.session.user as { id?: string } | undefined)?.id;
    const startCompanies = (user: string) => {
      const companies = myCompaniesQueryOptions(client, liveTeamApi, user, false);
      start(client.query({ ...companies, queryFn: async () => { await readyClient(); return companies.queryFn(); } }));
    };
    // FLOW-1367: this phone knows no company for the user, so Home is about to send them to /setup/welcome (setup/route.tsx, model.ts decideEntry): only the
    // two reads that decide it are used (the company id in the P&L's answer, and the company list). The rest would be thrown away, and some raise
    // `forbidden` without a company and are retried. A phone that knows a company starts everything: an open setup run is not told apart here.
    if (userId != null && shownCompanyFor(userId) == null) {
      start(client.query(dashboardQueryOptions("off", defaultPeriod())));
      startCompanies(userId);
      return;
    }
    start(client.query(cashMonthsQueryOptions("off", CASH_MONTHS)));
    start(client.query(dashboardQueryOptions("off", defaultPeriod())));
    // Another month (`?month=`) is not the forecast's or the lists' current one: Home reads those itself.
    const today = israelToday();
    const current = today.slice(0, 7);
    const isCurrent = homeMonthKey(location.search, today, null, true) === current;
    if (isCurrent) {
      client.query(monthForecastQueryOptions("off", current)).catch(() => undefined);
      // FLOW-1362: the lists are read in the books currency (null, the server's default), so they need no answer to start.
      for (const side of ["in", "out"] as const) {
        client.infiniteQuery(cashLinesQueryOptions("off", current, side, null, null, HOME_LINES_PAGE)).catch(() => undefined);
      }
    }
    // FLOW-1367: list_my_companies goes right behind the figures and the two lists, not last: the role stays "loading" until it answers, which holds
    // Home's write controls and the setup resume. The attention reads follow it. The team API sends its request at once, without the wait for the
    // token every other read has (readyClient), which would put it ahead of the figures in the read queue, so it waits there too.
    // Its key names the session's user: a session that carries none (it is not the shape the auth client returns) is left to Home's own read.
    if (userId != null) startCompanies(userId);
    // FLOW-1364: the attention reads, behind the figures, the priority reads and the company list (the order of the calls is the order of the requests).
    start(client.query(unpaidQueryOptions("off")));
    // The late row waits for month_forecast's answer, not for this one (forecast-skip.ts), so it still draws once (FLOW-1254, FLOW-1259).
    if (isCurrent) start(client.query(missingBillsQueryOptions("off")));
    start(client.query(recurringChangesQueryOptions("off")));
    start(client.query(transferMatchCountQueryOptions("off")));
    start(client.query(utilityRefundCountQueryOptions("off")));
    start(client.query(jevBookingsQueryOptions("off", true)));
    if (isCurrent) {
      start(client.query(recurringScheduleQueryOptions()));
      start(client.query(cashToDayQueryOptions("off", shiftMonthKey(current, -1), Number(today.slice(8, 10)))));
    }
  }, () => undefined);
}
