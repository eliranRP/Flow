import { type CashMonths, type CashToDay } from "@flow/shared";
import { SyncStrip } from "../ui/sync-strip";
import { cashHasBooks, dashboardHasBooks } from "../by-currency";
import { lazy, Suspense, useEffect, useRef, useState, type ReactNode } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { unpaidMayBeOpen, unpaidOpenGross, unpaidTotals } from "../unpaid";
import { useAuth } from "../auth";
import { cashLinesPath, cashMonthKey, cashRows, shownCashRows } from "../cash";
import { HOME_LINES_PAGE, useCashLinesQuery, useCashMonthData, useCashMonthsQuery, useCashYearsQuery } from "../use-cash";
import { useCashToDayQuery } from "../use-cash-to-day";
import { Amount } from "../ui/amount";
import { useSheetHistory } from "../ui/back";
import { pageEnterStyle } from "../ui/motion";
import { israelToday } from "../ui/date-math";
import { shiftMonthKey } from "../period";
import { homeMonthKey, homeMonthPath, homeMonthState, homeMonthSteps } from "../home-month";
import { useAfterFirstPaint } from "../after-paint";
import { useMonthForecastQuery } from "../month-forecast-query";
import { FutureForecastRow, HomeBandActions, HomeCompactBar, HomeFigures, HomeFutureFigures, HomeMonthPill, HomeSwipeFigures, ForecastRow, homeMonthLabel, monthName, type HomeFigureRows, type HomeMonthNav } from "./home-parts";
import { ActivityFilterControl, HomeActivity, HomeFutureActivity, type ActivityFilter, type ActivitySkip, type HomeActivityData, type HomeFuture } from "./home-activity";
import { markSkipPeekSeen, skipPeekSeen, useForecastSkip, useHomeLateBillsQuery } from "../forecast-skip";
import { useHoldWrites } from "../use-is-viewer";
import { useRecurringScheduleQuery } from "../recurring-schedule";
import { AttentionCards } from "../ui/attention-cards";
import { useDockedFilter } from "../ui/dock-filter";
import { MonthDrawer, type DrawerFigure } from "./month-drawer";
import { BandLoadFailed, BandOfflineLine, useOnline } from "../ui/band-states";
import type { BannerRow } from "../ui/banner";
import { Button } from "../ui/button";
import { FailureLine } from "../ui/empty-state";
import { BankIcon } from "../ui/icons";
import { CashHomeSkeleton } from "./home-skeleton";
import { TopBand, useBandGone } from "../ui/top-band";
import { previewFails, useHomePreview, usePreviewSearch } from "../preview";
import { screenPhase } from "../query-phase";
import { useHoldOwnerSettings } from "../use-is-viewer";
import { CompanySwitcher } from "./company-switcher";
import { useDashboardQuery, useUnpaidQuery } from "../use-books";
import { useKeptOpenInvoices } from "../kept-reads";
import { amountChangeView, beyondBigChanges } from "../amount-changes";
import { chargeChangeViews, lateCounts, lateItemName, lateTarget } from "../forecast";
import { useHomeRecurringQueries } from "../home-recurring-reads";
import { attentionRows } from "./attention-rows";
import { useTransferMatchCountQuery } from "../transfer-match-count";
import { useUtilityRefundCountQuery } from "../utility-refund-count";
import { reviewWaiting, useJevBookingCountQuery } from "../jev-booking-count";
import { cardWeek, weeklyCardHidden } from "../weekly-card";
import { useReturningRecurringOwner } from "../recurring-tip";

// FLOW-517: the weekly summary sheet loads only when the push's `?week=` link opens Home.
const WeeklySummaryRoute = /* @__PURE__ */ lazy(() => import("./weekly-summary-sheet").then((m) => ({ default: m.WeeklySummaryRoute })));
// FLOW-956: last week's card, Sunday to Tuesday; it and its read load in their own chunk too.
const WeeklySummaryCardSlot = /* @__PURE__ */ lazy(() => import("./weekly-summary-card").then((m) => ({ default: m.WeeklySummaryCardSlot })));
// FLOW-1056: Home on next month: its forecast's reads load in their own chunk too.
const HomeFutureReads = /* @__PURE__ */ lazy(() => import("./home-future-month").then((m) => ({ default: m.HomeFutureReads })));

/** Next month while its chunk and its reads are on their way. */
const FUTURE_LOADING: HomeFuture = { phase: "loading", offline: false, onRetry: () => undefined, figures: null, groups: [] };

export { attentionRows };

/** Marks the page while a band shows (the status bar follows it). FLOW-958: a failure keeps the band. */
function useBandMark(shown: boolean) {
  useEffect(() => {
    if (!shown) return;
    document.documentElement.dataset.band = "on";
    return () => {
      delete document.documentElement.dataset.band;
    };
  }, [shown]);
}

/**
 * FLOW-364 (board, StatesHomeEmpty): the cash first run with no books. `leading` is the company
 * (or nothing in preview); `currency` is the company's base currency.
 */
export function CashEmptyHome({
  leading,
  search,
  example,
  holdWrites,
  currency = "ILS",
}: {
  leading?: ReactNode;
  search: string;
  example?: ReactNode;
  holdWrites: boolean;
  currency?: string;
}) {
  // FLOW-364 (board, StatesHomeEmpty): the band with the month and a zero figure, then the bank card and what will show here.
  const currentKey = israelToday().slice(0, 7);
  return (
    <div className="flex min-h-full min-w-0 flex-1 flex-col">
      <TopBand
        preview={false}
        example={example}
        wordmark={false}
        leading={leading}
        trailing={<HomeBandActions isPast={false} currentName="" search={search} />}
      >
        <div className="ui-band-body ui-band-body-empty">
          <p className="ui-band-month-static">{homeMonthLabel(currentKey)}</p>
          <div className="ui-band-hero">
            <div className="ui-hero">
              <p className="ui-band-label t-line2">{`תזרים ${monthName(currentKey)}`}</p>
              <h1 className="ui-hero-figure ui-band-fade"><span><Amount agorot={0n} currency={currency} size="hero" /></span></h1>
              <p className="ui-hero-explain t-line2">עוד אין תנועות. הן יגיעו מהבנק.</p>
            </div>
          </div>
        </div>
      </TopBand>
      <section className="ui-home-empty-card" dir="rtl" aria-labelledby="home-empty-title">
        <span className="ui-home-empty-icon" aria-hidden="true"><BankIcon size={24} /></span>
        <h2 id="home-empty-title" className="ui-home-empty-title">חברו את הבנק</h2>
        <p className="ui-home-empty-body">Flow מביא את התנועות מ־Mercury, ממיין אותן לפי פרויקט ומחשב את הרווח. לוקח דקה.</p>
        {/* FLOW-328 / FLOW-601: a bank starts the books, so the action opens the connections page; the owner's only. */}
        {holdWrites ? null : (
          <>
            <Button full to={`/settings/connections${search}`}>חיבור Mercury</Button>
            <p className="ui-home-empty-link-row"><Link to={`/add${search}`} className="ui-home-empty-manual">בינתיים, הוספה ידנית</Link></p>
          </>
        )}
      </section>
      <section className="ui-home-empty-what" dir="rtl" aria-labelledby="home-empty-what-title">
        <h2 id="home-empty-what-title" className="ui-home-empty-what-title">מה יופיע כאן</h2>
        <ul className="ui-home-empty-list">
          <li>כמה נכנס וכמה יצא החודש, מול החודש הקודם</li>
          <li>שורות שמחכות לאישור שלכם</li>
          <li>תזרים צפוי לסוף החודש לפי הקבועים והחשבוניות</li>
        </ul>
      </section>
    </div>
  );
}

/**
 * Home: the month's cash (FLOW-413, the owner's "Cash first"), redesigned in FLOW-364. The band
 * holds the company, +, קבועים and ⋯ (FLOW-1103), the month pill, its figures and the forecast row.
 * FLOW-1036 (v3, pattern Overview): under it the דורש טיפול cards, then the month's activity with
 * its filter, which docks into the compact bar. A past month reads the same way in the darker band.
 * FLOW-1056: next month is a third state, its forecast as the month's data (home-future-month.tsx); FLOW-1066: so is every
 * month of the forecast, 12 months ahead.
 * The month comes from `?month=`.
 */
export function HomeScreen({ example }: { example?: ReactNode } = {}) {
  const preview = useHomePreview();
  const search = usePreviewSearch();
  const location = useLocation();
  const navigate = useNavigate();
  const { status } = useAuth();
  // FLOW-601: connecting a bank is the owner's.
  const holdWrites = useHoldOwnerSettings();
  const previewing = preview !== "off";
  const cash = useCashMonthsQuery();
  const dashboard = useDashboardQuery();
  // FLOW-1392: list_unpaid holds only imported invoices (the removed SUMIT sync's), so it is read only when get_dashboard says the company has some.
  // Without the flag the list is empty by construction: Home draws nothing for it (as it did for the empty answer), and no read is sent.
  // FLOW-1401: until some dashboard answer is in (a kept one of this period counts), a kept answer of another period or day says it (a kept unpaid list
  // is drawn at once, as before FLOW-1392); the dashboard's own flag decides from then on, so a flag that turned off drops the row when that answer lands.
  const keptFlag = useKeptOpenInvoices(!previewing && dashboard.data == null);
  const unpaidWanted = dashboard.data == null ? keptFlag === true : unpaidMayBeOpen(dashboard.data);
  const unpaid = useUnpaidQuery(unpaidWanted);
  // FLOW-415: recurring charges 20% or more off their usual amount. A failed read hides the rows.
  // FLOW-1437: the smaller amount changes (more than 1%), the payments the 20% rows leave out. A failed read hides the row.
  // FLOW-1442: both lists come from one read (the same keys as the Recurring and amount-changes screens').
  const { changes, amountChanges } = useHomeRecurringQueries();
  // FLOW-941: suggested transfers between two Mercury connections, a count. A failed read hides the row.
  const transfers = useTransferMatchCountQuery();
  // FLOW-1135: the utility bills the tenant did not pay back, a count and a total. A failed read hides the row.
  const utilities = useUtilityRefundCountQuery();
  // FLOW-955 (owner): Jev's bookings waiting for review count in לאישור too.
  const jevBookings = useJevBookingCountQuery();
  // FLOW-1015: the קבועים tip is for an owner who had the tab: one with recurring rows.
  const recurringOwner = useReturningRecurringOwner(!previewing);
  const cashPhase = screenPhase(preview, cash);
  const dashboardPhase = screenPhase(preview, dashboard);
  // Home waits on cash_months alone when it holds a line. Only a company with no recent line
  // waits for get_dashboard too, so the empty state never shows before Flow knows.
  const cashBooks = cashPhase.kind === "ready" && cash.data != null && cashHasBooks(cash.data);
  const dashboardGate = cashBooks ? null : dashboardPhase;
  const errorPhase = cashPhase.kind === "error" ? cashPhase : dashboardGate?.kind === "error" ? dashboardGate : null;
  const ready = cashPhase.kind === "ready" && (cashBooks || dashboardPhase.kind === "ready");
  const showBooks = ready && cash.data != null && (cashBooks || (dashboard.data != null && dashboardHasBooks(dashboard.data)));
  const loading = errorPhase == null && (cashPhase.kind === "loading" || dashboardGate?.kind === "loading" || (!previewing && status === "loading" && !showBooks));
  const failed = errorPhase != null || previewFails(preview);
  const offline = errorPhase != null ? errorPhase.offline : preview === "error";
  useBandMark(failed || showBooks);
  const online = useOnline();
  // FLOW-1019 (owner, 2026-11-03) held the forecast row and the two activity lists until Home had drawn its figures.
  // FLOW-1353 (owner, 2026-11-29: "Start them at boot, measure") starts them at boot (home-early-reads.ts) and at mount.
  const afterPaint = useAfterFirstPaint(showBooks);
  // FLOW-1346: cash_years still waits for first paint. It only bounds the month picker's earliest month (firstKey).
  const years = useCashYearsQuery(afterPaint);

  const today = israelToday();
  const currentKey = today.slice(0, 7);
  const firstKey = years.data?.first_month ? cashMonthKey(years.data.first_month) : null;
  // FLOW-1056, FLOW-1066: the forecast's months (next month to 12 ahead) are months Home shows; a preview has no
  // forecast, so it stops at this one.
  const withForecast = !previewing;
  const monthKey = homeMonthKey(location.search, today, firstKey, withForecast);
  const isCurrent = monthKey === currentKey;
  const isFuture = homeMonthState(monthKey, currentKey) === "future";
  const older = useCashMonthData(monthKey);
  const base = cash.data?.base_currency ?? "ILS";
  // FLOW-364: the previous month up to the same day (the current month), and the month-end forecast for the
  // forecast row (FLOW-1008: the תזרים צפוי screen's own read, so both show one number). Both on the current month only.
  const sameDay = useCashToDayQuery(shiftMonthKey(monthKey, -1), Number(today.slice(8, 10)), isCurrent);

  // FLOW-1353: it needs only the month, so it starts at mount (at boot on a cold open: the same key).
  const monthForecast = useMonthForecastQuery(currentKey, isCurrent);
  // FLOW-403: late recurring bills, a count on the attention box. A failed read just hides the row.
  // FLOW-1248: without the charges taken out of this month, so the overrides are read with the bills.
  // FLOW-1252: the late rows are drawn on the current month only, so another month reads neither of the two.
  // FLOW-1254: the late row waits for those overrides, so it draws once, at its final count.
  // FLOW-1259: on the current month both reads start at mount, not after first paint.
  // FLOW-1362: the overrides and the currency come with the month forecast's answer (month_forecast), so neither is read again.
  const missing = useHomeLateBillsQuery(monthForecast, isCurrent);
  const late = lateCounts(missing.data ?? []);
  // FLOW-1079: a charge in נותר לשלם swipes out of this month's forecast (the forecast's own "לא החודש"). An editor may; a viewer not.
  const holdForecast = useHoldWrites();
  const forecastSkip = useForecastSkip(currentKey, monthName(currentKey), monthForecast.data?.overrides ?? null);
  const [peekSeen, setPeekSeen] = useState(skipPeekSeen);
  const skip: ActivitySkip | undefined = !isCurrent || previewing || holdForecast || monthForecast.data == null ? undefined : {
    skipped: forecastSkip.skipped,
    monthLabel: monthName(currentKey),
    onSkip: (row) => { if (row.forecastKey != null) forecastSkip.set(row.forecastKey, true, row.title); },
    onRestore: (row) => { if (row.forecastKey != null) forecastSkip.set(row.forecastKey, false, row.title); },
    peek: !peekSeen,
    onPeeked: markPeek,
  };
  // The hint shows once per phone: stored at once, and dropped from the row after its slide (about a second).
  const peekTimer = useRef<number | null>(null);
  useEffect(() => () => {
    if (peekTimer.current != null) window.clearTimeout(peekTimer.current);
  }, []);
  function markPeek() {
    if (peekTimer.current != null) return;
    markSkipPeekSeen();
    peekTimer.current = window.setTimeout(() => { setPeekSeen(true); }, 1600);
  }
  // FLOW-1036: the month's activity: the recurring schedule, and the current month's lines for the one-off group
  // (FLOW-1353: at boot, like the forecast; FLOW-1362: without the currency). Both on the current month only.
  const schedule = useRecurringScheduleQuery(isCurrent && !previewing);
  // FLOW-1056 (owner): a past month shows its own lines the same way (no schedule: that is the current month's).
  const linesKey = isFuture ? currentKey : monthKey;
  // FLOW-1362: in the books currency (null: the server's default), so they start without waiting for the months' base.
  const linesIn = useCashLinesQuery(linesKey, "in", null, !isFuture, null, HOME_LINES_PAGE);
  const linesOut = useCashLinesQuery(linesKey, "out", null, !isFuture, null, HOME_LINES_PAGE);

  function retry() {
    if (previewing) {
      void navigate("/?preview=1");
      return;
    }
    void cash.refetch();
    void dashboard.refetch();
    if (unpaidWanted) void unpaid.refetch();
  }

  // FLOW-517: the push's link (`?week=<Sunday>`) opens the week's summary over Home. The sheet's own
  // chunk checks the week and drops the parameter on close, so Home's first load carries only this.
  const withWeekly = (page: ReactNode) => previewing || !new URLSearchParams(location.search).has("week") ? page : (
    <>
      {page}
      <Suspense fallback={null}>
        <WeeklySummaryRoute />
      </Suspense>
    </>
  );

  if (loading) return withWeekly(<CashHomeSkeleton preview={previewing} example={example} />);

  if (failed) {
    return (
      <BandLoadFailed
        title={`${monthName(monthKey)} לא נטען`}
        offline={offline || !online}
        onRetry={retry}
        leading={previewing ? undefined : <CompanySwitcher fallbackName={dashboard.data?.name} />}
      />
    );
  }

  if (!showBooks || cash.data == null) {
    // FLOW-601: connecting a bank is the owner's.
    return withWeekly(
      <CashEmptyHome
        leading={previewing ? undefined : <CompanySwitcher fallbackName={dashboard.data?.name} />}
        search={search}
        example={example}
        holdWrites={holdWrites}
      />,
    );
  }

  // The selected month's figures: Home's recent months, or an older month's year (its own read). Next month's
  // figures are its forecast; the recent months hold this month's cash out, which its expense line compares with.
  const data = isCurrent || isFuture ? cash.data : older.query.data;
  if (data == null) return withWeekly(<CashHomeSkeleton preview={previewing} example={example} />);

  const unpaidPhase = screenPhase(preview, unpaidWanted ? unpaid : undefined);
  // A kept answer for a company that no longer has an open imported invoice is not shown.
  const unpaidRows = unpaidWanted ? unpaid.data ?? [] : [];
  const unpaidGross = unpaidPhase.kind === "ready" ? unpaidOpenGross(unpaidRows, base) : 0n;
  const currentRow = cash.data.months.find((month) => cashMonthKey(month.month) === currentKey);
  const net = cashRows(currentRow, base).find((row) => row.currency === base)?.net_minor ?? 0n;
  const build = isCurrent ? monthForecast.data?.build ?? null : null;
  // The screen's big number: the cash net today, plus what is still to come in, less what is still to go out.
  // The row shows once the forecast is read, and only when something is still expected.
  const forecast = build == null || build.income.length + build.expense.length + build.small.length === 0
    ? null
    : net + build.incomeTotal - build.expenseTotal;
  const navigateTo = (key: string) => {
    void navigate(homeMonthPath(key, location.search, currentKey), { replace: true });
  };
  const weekly = previewing || !isCurrent ? null : cardWeek(today);
  const linesData = linesIn.data == null || linesOut.data == null ? null : [...(linesIn.data.pages[0]?.rows ?? []), ...(linesOut.data.pages[0]?.rows ?? [])];
  const activity: HomeActivityData | null = previewing || isFuture ? null : isCurrent ? {
    schedule: schedule.data ?? null,
    scheduleFailed: schedule.isError,
    lines: linesData,
    linesFailed: linesIn.isError || linesOut.isError,
    onRetry: () => {
      if (schedule.isError) void schedule.refetch();
      if (linesIn.isError) void linesIn.refetch();
      if (linesOut.isError) void linesOut.refetch();
    },
  } : {
    schedule: null,
    scheduleFailed: false,
    lines: linesData,
    linesFailed: linesIn.isError || linesOut.isError,
    onRetry: () => {
      if (linesIn.isError) void linesIn.refetch();
      if (linesOut.isError) void linesOut.refetch();
    },
    past: { more: linesIn.hasNextPage || linesOut.hasNextPage },
  };

  const home = (future: HomeFuture | null) => (
    <CashHome
      data={data}
      monthKey={monthKey}
      currentKey={currentKey}
      firstKey={firstKey}
      previewing={previewing}
      search={search}
      attention={isCurrent ? attentionRows({
        pending: reviewWaiting(dashboard.data?.review_count ?? 0, jevBookings.data),
        transfers: transfers.data ?? 0,
        utilities: utilities.data,
        unpaidCount: unpaidPhase.kind === "ready" ? unpaidRows.length : 0,
        unpaidGross,
        currency: base,
        unpaidOther: unpaidPhase.kind === "ready" ? unpaidTotals(unpaidRows).filter((total) => total.currency !== base && total.minor !== 0n) : [],
        missingCount: late.expense,
        missingIncome: late.income,
        missingName: lateItemName(missing.data ?? [], false),
        missingIncomeName: lateItemName(missing.data ?? [], true),
        missingTarget: lateTarget(missing.data ?? [], false),
        missingIncomeTarget: lateTarget(missing.data ?? [], true),
        changes: chargeChangeViews(changes.data ?? [], search),
        amountChanges: beyondBigChanges(amountChanges.data ?? [], changes.data ?? []).map(amountChangeView),
        search,
      }) : []}
      // A failed unpaid read, or a failed get_dashboard (the review count) once cash drew the books.
      attentionFailed={isCurrent && (unpaidPhase.kind === "error" || dashboardPhase.kind === "error")}
      onAttentionRetry={() => {
        if (unpaidPhase.kind === "error" && unpaidWanted) void unpaid.refetch();
        if (dashboardPhase.kind === "error") void dashboard.refetch();
      }}
      sameDay={isCurrent ? sameDay.data ?? null : null}
      forecast={forecast}
      // FLOW-1031: until the forecast's read answers, the row keeps its place, so the attention box does not move.
      forecastPending={isCurrent && !previewing && monthForecast.data == null && !monthForecast.isError}
      onStepMonth={navigateTo}
      offlineSince={previewing || online ? null : cash.dataUpdatedAt}
      activity={activity}
      skip={skip}
      canSkipFuture={!previewing && !holdForecast}
      withForecast={withForecast}
      future={future}
      lateRecurring={isCurrent ? late.expense + late.income : 0}
      recurringTip={recurringOwner}
      weekly={weekly == null || weeklyCardHidden(weekly) ? null : (
        <Suspense fallback={null}>
          <WeeklySummaryCardSlot weekStart={weekly} />
        </Suspense>
      )}
      company={previewing ? undefined : <CompanySwitcher fallbackName={dashboard.data?.name} />}
    />
  );
  if (!isFuture) return withWeekly(home(null));
  const recent = cash.data;
  return withWeekly(
    <Suspense fallback={home(FUTURE_LOADING)}>
      <HomeFutureReads today={today} month={monthKey} currency={base} cash={recent} search={search} canSkip={!previewing && !holdForecast}>
        {home}
      </HomeFutureReads>
    </Suspense>,
  );
}

/**
 * The band, the figures, the attention cards and the month's activity. `data` holds the selected month
 * (and the month before it, for the comparison). Pure: HomeScreen supplies the reads.
 */
export function CashHome({
  data,
  monthKey,
  currentKey,
  firstKey = null,
  previewing,
  search,
  attention,
  attentionFailed = false,
  onAttentionRetry,
  example,
  weekly,
  company,
  sameDay = null,
  forecast = null,
  forecastPending = false,
  onStepMonth,
  initialDrawerOpen = false,
  drawerYearMonths,
  syncing = null,
  offlineSince = null,
  activity = null,
  skip,
  canSkipFuture = false,
  withForecast = false,
  future = null,
  initialFilter = "all",
  lateRecurring = 0,
  recurringTo,
  recurringTip = false,
}: {
  data: NonNullable<CashMonths>;
  /** The month shown (YYYY-MM). */
  monthKey: string;
  /** This month (YYYY-MM): a month before it is a past month. */
  currentKey: string;
  /** The books' first month with data (YYYY-MM), or null. */
  firstKey?: string | null;
  previewing: boolean;
  search: string;
  attention: BannerRow[];
  /** A read behind the attention box failed (unpaid, or the review count): a retry line above it. */
  attentionFailed?: boolean;
  onAttentionRetry?: () => void;
  /** Storybook sample label. The live home never passes it. */
  example?: ReactNode;
  /** FLOW-956: last week's summary card, under the band (Sunday to Tuesday, the current month). */
  weekly?: ReactNode;
  /** FLOW-1036: the month's activity reads (the current month only); null draws no activity. */
  activity?: HomeActivityData | null;
  /** FLOW-1079: the current month's swipes out of the forecast and back. */
  skip?: ActivitySkip;
  /** FLOW-1079: a month to come's rows swipe out of its forecast too (not for a viewer or a preview). */
  canSkipFuture?: boolean;
  /** FLOW-1056, FLOW-1066: the forecast's months are months to step to (the band's arrows, the drawer's cells); not in a preview. */
  withForecast?: boolean;
  /** FLOW-1056: the month's forecast, when `monthKey` is a month to come: the band's figures and the activity. */
  future?: HomeFuture | null;
  /** Stories start on a filter. */
  initialFilter?: ActivityFilter;
  /** FLOW-986: late recurring bills and income, the count on the band's קבועים icon (FLOW-1017). */
  lateRecurring?: number;
  /** FLOW-986: where the קבועים icon and the activity's link go (the dev fixtures' own path). */
  recurringTo?: string;
  /** FLOW-987: may show the one-time tip under the band's קבועים icon. */
  recurringTip?: boolean;
  /** FLOW-601: the company's name, which opens the חברה sheet, on the band's row 1. */
  company?: ReactNode;
  /** FLOW-364: the previous month's figures up to today's day, from cash_month_to_day (the current month only). */
  sameDay?: CashToDay | null;
  /** FLOW-364: the forecast for the month's end, in the base currency, or null to hide the row. */
  forecast?: bigint | null;
  /** FLOW-1031: the forecast is still being read: its row's place is kept, with a bar for the figure. */
  forecastPending?: boolean;
  /** Steps Home to another month (the arrows, a swipe, the drawer). */
  onStepMonth: (key: string) => void;
  /** Stories open the drawer at once. */
  initialDrawerOpen?: boolean;
  /** Dev route: the drawer's year, in place of the live query. */
  drawerYearMonths?: NonNullable<CashMonths>;
  /** A background refresh runs: the strip over the band says what it syncs (the board's syncing frame). A fixture only for now: the live Home reads no sync status. */
  syncing?: string | null;
  /** FLOW-958: offline, when the figures shown were read (ms); null while online. */
  offlineSince?: number | null;
}) {
  const state = homeMonthState(monthKey, currentKey);
  const isPast = state === "past";
  const isFuture = state === "future";
  const base = data.base_currency;
  const month = data.months.find((row) => cashMonthKey(row.month) === monthKey);
  const rows = shownCashRows(month, base);
  const baseRow = rows[0];
  const prevKey = shiftMonthKey(monthKey, -1);
  const prevMonth = data.months.find((row) => cashMonthKey(row.month) === prevKey);
  const hasPrev = prevMonth != null;
  const prevBase = prevMonth == null ? undefined : cashRows(prevMonth, base).find((row) => row.currency === base);
  const compare = isPast
    ? prevBase == null ? null : { in_minor: prevBase.in_minor, out_minor: prevBase.out_minor }
    : sameDay == null ? null : {
        in_minor: sameDay.find((row) => row.currency === base)?.in_minor ?? 0n,
        out_minor: sameDay.find((row) => row.currency === base)?.out_minor ?? 0n,
      };
  const figures: HomeFigureRows = {
    currency: base,
    rows,
    compare,
    previousName: hasPrev ? monthName(prevKey) : null,
    day: isPast ? null : Number(israelToday().slice(8, 10)),
    isPast,
  };
  const [drawerOpen, setDrawerOpen] = useState(initialDrawerOpen);
  const setDrawer = useSheetHistory("month", drawerOpen, setDrawerOpen);
  // A pick closes the drawer by its history pop. The month moves after that pop: a navigation sent
  // before it would be undone by the pop (FLOW-364).
  const pendingMonth = useRef<string | null>(null);
  useEffect(() => {
    if (drawerOpen || pendingMonth.current == null) return;
    const key = pendingMonth.current;
    pendingMonth.current = null;
    onStepMonth(key);
    // The sheet's close and the month's history entry restore the scroll they saved, so the top is set
    // again after both have run (FLOW-364).
    window.scrollTo({ top: 0 });
    window.requestAnimationFrame(() => {
      window.scrollTo({ top: 0 });
    });
  }, [drawerOpen, onStepMonth]);
  // FLOW-1056, FLOW-1066: the later arrow steps through the forecast's months, like any month, to its last.
  const nav: HomeMonthNav = {
    ...homeMonthSteps(monthKey, currentKey, firstKey, withForecast),
    onStep: onStepMonth,
    onOpenDrawer: () => {
      setDrawer(true);
    },
  };
  const compactShown = useBandGone();
  const animate = useMonthDirection(monthKey);
  // FLOW-1036: one filter in two places, the page and the bar's dock; a pick while docked brings the list's top under
  // the bar. FLOW-1056: next month has no filter (nothing has moved yet to sort).
  const filtered = activity != null && !isFuture;
  const [filter, setFilter] = useState<ActivityFilter>(initialFilter);
  const dockFilter = useDockedFilter({ barShown: compactShown && filtered, bar: 64 });
  const pickFilter = (next: ActivityFilter) => {
    setFilter(next);
    dockFilter.scrollUnderBar();
  };

  return (
    <div className="flex min-h-full min-w-0 flex-1 flex-col">
      <SyncStrip label={syncing} />
      <div className="m-page-enter" style={pageEnterStyle(0)}>
        <TopBand
          wordmark={false}
          preview={previewing}
          example={example}
          tone={isPast ? "past" : "current"}
          leading={company}
          trailing={<HomeBandActions isPast={isPast} currentName={monthName(currentKey)} search={search} lateRecurring={lateRecurring} recurringTo={recurringTo} recurringTip={recurringTip} />}
        >
          <div className="ui-band-body">
            {offlineSince == null ? null : <BandOfflineLine since={offlineSince} />}
            <HomeMonthPill monthKey={monthKey} nav={nav} />
            <HomeSwipeFigures monthKey={monthKey} nav={nav}>
              {isFuture ? (
                <HomeFutureFigures monthKey={monthKey} figures={future?.figures ?? null} failed={future?.phase === "failed"} animate={animate} />
              ) : (
                <HomeFigures monthKey={monthKey} figures={figures} search={search} animate={animate} />
              )}
            </HomeSwipeFigures>
            {isPast ? null : isFuture ? (
              <FutureForecastRow
                monthKey={monthKey}
                currentKey={currentKey}
                search={search}
                profitMinor={future?.figures?.profitMinor ?? null}
                currency={base}
                failed={future?.phase === "failed"}
              />
            ) : forecast != null ? (
              <Link to="/forecast" className="ui-home-forecast-link">
                <ForecastRow monthKey={monthKey} minor={forecast} currency={base} />
              </Link>
            ) : forecastPending ? (
              <div className="ui-home-forecast-link" aria-hidden="true">
                <ForecastRow monthKey={monthKey} minor={null} currency={base} />
              </div>
            ) : null}
          </div>
        </TopBand>
      </div>

      {weekly}

      {attentionFailed ? (
        <div className="ui-page-pad">
          <FailureLine
            offline={false}
            onRetry={() => {
              onAttentionRetry?.();
            }}
          />
        </div>
      ) : null}
      {/* Design lead: Home shows money that needs a hand whatever its main figure; no rows, no section.
          FLOW-958: it comes right after the band, so the review card is above the fold. FLOW-1036: row-cards;
          FLOW-1419: each leaves once its issue is handled (decision 0279). */}
      <div className="m-page-enter" style={pageEnterStyle(1)}>
        {state !== "current" || attention.length === 0 ? null : (
          <div className="ui-page-pad ui-home-attn">
            <AttentionCards rows={attention} />
          </div>
        )}
      </div>

      {isFuture ? (
        future == null ? null : (
          <div className="ui-page-pad m-page-enter" style={pageEnterStyle(2)}>
            <HomeFutureActivity monthKey={monthKey} future={future} base={base} canSkip={canSkipFuture} />
          </div>
        )
      ) : activity == null ? null : (
        <div className="ui-page-pad m-page-enter" style={pageEnterStyle(2)}>
          <HomeActivity
            activity={activity}
            filter={filter}
            onFilter={pickFilter}
            markRef={dockFilter.markRef}
            docked={dockFilter.docked}
            base={base}
            search={search}
            recurringHref={`${recurringTo ?? "/recurring"}${search}`}
            skip={skip}
            close={isPast ? {
              name: monthName(monthKey),
              inMinor: baseRow?.in_minor ?? 0n,
              outMinor: baseRow?.out_minor ?? 0n,
              linesHref: cashLinesPath(monthKey, "out", base, search),
            } : null}
          />
        </div>
      )}

      <HomeCompactBar
        monthKey={monthKey}
        net={isFuture ? future?.figures?.netMinor ?? null : baseRow?.net_minor ?? 0n}
        currency={base}
        isPast={isPast}
        nav={nav}
        shown={compactShown}
        dock={filtered ? <ActivityFilterControl value={filter} onChange={pickFilter} tone="band" past={activity.past != null} /> : undefined}
        docked={dockFilter.docked}
      />
      <MonthDrawer
        open={drawerOpen}
        figure={drawerFigure({ monthKey, isPast, isFuture, net: baseRow?.net_minor ?? 0n, forecast, future })}
        onOpenChange={setDrawer}
        selectedKey={monthKey}
        firstKey={firstKey}
        base={base}
        yearMonths={drawerYearMonths}
        withForecast={withForecast}
        currentKey={currentKey}
        onPick={(key) => {
          pendingMonth.current = key;
          setDrawer(false);
          window.scrollTo({ top: 0 });
        }}
      />
    </div>
  );
}

/**
 * FLOW-1052 (V3-Home): the drawer's figure box for Home's month: the month-end forecast on the current month
 * (its cash to date until the forecast is read), a past month's closed net, next month's expected net.
 */
function drawerFigure({ monthKey, isPast, isFuture, net, forecast, future }: {
  monthKey: string;
  isPast: boolean;
  isFuture: boolean;
  net: bigint;
  forecast: bigint | null;
  future: HomeFuture | null;
}): DrawerFigure {
  const name = monthName(monthKey);
  if (isPast) return { label: `תזרים ${name}`, minor: net, sub: "חודש סגור · סופי" };
  if (isFuture) {
    const caption = future?.figures?.caption ?? "";
    return { label: `תזרים צפוי לסוף ${name}`, minor: future?.figures?.netMinor ?? null, sub: caption === "" ? "הערכה" : `הערכה · ${caption}` };
  }
  if (forecast != null) return { label: `תזרים צפוי לסוף ${name}`, minor: forecast, sub: "הערכה · לפי קבועים וחשבוניות פתוחות" };
  return { label: `תזרים ${name}`, minor: net, sub: "עד היום" };
}

/** The direction the band's figures came from, for the enter motion (earlier comes from the right in RTL). */
function useMonthDirection(monthKey: string): "earlier" | "later" | null {
  const [seen, setSeen] = useState(monthKey);
  const [direction, setDirection] = useState<"earlier" | "later" | null>(null);
  if (seen !== monthKey) {
    setSeen(monthKey);
    setDirection(monthKey < seen ? "earlier" : "later");
  }
  return direction;
}
