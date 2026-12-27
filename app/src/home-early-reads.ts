import type { QueryClient } from "@tanstack/react-query";
import { CASH_MONTHS } from "./cash";
import { missingBillsQueryOptions } from "./forecast";
import { homeMonthKey } from "./home-month";
import { homeRecurringQueryOptions } from "./home-recurring-reads";
import { jevBookingsQueryOptions } from "./jev-booking-count";
import { keptOpenInvoices } from "./kept-reads";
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
import { unpaidMayBeOpen } from "./unpaid";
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
 * The ones Home reads whatever the month (unpaid, recurring changes, the amount changes, the two counts, Jev's bookings, the company list) start on any
 * month; the ones it reads on the current month only (missing bills, the recurring schedule, the same-day cash) on the current month.
 * Not started here: anything that needs what is known only once Home mounts (a `?preview=` flag: the start returns above, so no
 * boot read is for a preview), and a month other than the current one for the current-month reads. No read depends on the viewer
 * role (`list_my_companies` is what answers it, and it starts here). `cash_years` (the month picker's earliest month) stays after
 * first paint (FLOW-1346), and the weekly summary card is its own chunk.
 *
 * FLOW-1392: `list_unpaid` is not one of them for a company without imported invoices: it starts only when get_dashboard's answer carries
 * `has_open_imported_invoices` (Home's hook waits for the same flag), so a company without any sends 14 boot requests, not 15.
 * FLOW-1401: for a company with some it is not at the tail: a kept dashboard answer with the flag starts it as soon as the kept rows are read,
 * and with none kept (a first visit) it starts when get_dashboard lands; either way at the head of the read queue (`priority`).
 *
 * FLOW-1367: `list_my_companies` goes right behind the figures, the forecast and the lists (it was last), so the role leaves "loading" sooner.
 * FLOW-1376: a phone with no saved company starts the same full set in the same order (the FLOW-1367 two-read branch saved no request: HomeScreen's
 * own hooks sent the rest at mount, before the setup redirect, so it only delayed the boot for a new phone).
 * FLOW-1441: Home reads the amount changes on a cold start on every month (FLOW-1437), so the boot starts them, last, behind every other boot
 * read (each of those fills a part of Home, so none goes out later than before), instead of at Home's mount; the same key as Home's, so it is
 * one request.
 * FLOW-1442: the amount changes and the 20% changes are one read now (`recurring_changes_both`, home-recurring-reads.ts), sent where
 * `recurring_changes` was, so the amount changes go out earlier than under FLOW-1441 and nothing goes out later.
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
    start(client.query(cashMonthsQueryOptions("off", CASH_MONTHS)));
    const dashboard = client.query(dashboardQueryOptions("off", defaultPeriod()));
    start(dashboard);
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
    // FLOW-1392: unpaid only for a company that can have an open imported invoice (the list is empty for any other).
    // FLOW-1401: a kept get_dashboard answer of this company that carries the flag starts it without waiting for the fresh answer (the boot reads
    // the kept dashboard rows itself: Home's put-back lands after the first render); with none kept, or one without the flag, it starts when
    // get_dashboard lands. Either way it goes with `priority`, ahead of the reads still queued (read-cap.ts), not at their tail. The attention
    // reads below are queued at once, as before, so a company without the flag sends the same reads in the same order.
    start(keptOpenInvoices().then((kept) => (kept === true
      ? client.query(unpaidQueryOptions("off", true))
      : dashboard.then((answer) => (unpaidMayBeOpen(answer) ? client.query(unpaidQueryOptions("off", true)) : undefined)))));
    // The late row waits for month_forecast's answer, not for this one (forecast-skip.ts), so it still draws once (FLOW-1254, FLOW-1259).
    if (isCurrent) start(client.query(missingBillsQueryOptions("off")));
    // FLOW-1442: the 20% changes and the amount changes are one read, at this place (recurring_changes' own); the two keys are Home's, so each is
    // filled from its half of the answer and Home's hooks pick them up, one request for both.
    const recurring = homeRecurringQueryOptions("off");
    start(client.query(recurring.changes));
    start(client.query(recurring.amountChanges));
    start(client.query(transferMatchCountQueryOptions("off")));
    start(client.query(utilityRefundCountQueryOptions("off")));
    start(client.query(jevBookingsQueryOptions("off", true)));
    if (isCurrent) {
      start(client.query(recurringScheduleQueryOptions()));
      start(client.query(cashToDayQueryOptions("off", shiftMonthKey(current, -1), Number(today.slice(8, 10)))));
    }
  }, () => undefined);
}
