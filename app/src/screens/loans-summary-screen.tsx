import "../ui/lazy.css";
import { useQueries, useQuery } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { getSupabase } from "../lib/supabase";
import { useHomePreview, usePreviewSearch } from "../preview";
import { useDashboardQuery } from "../use-books";
import { assertNoError } from "../use-write";
import { ViewerScope } from "../use-is-viewer";
import { Button } from "../ui/button";
import { Card } from "../ui/card";
import { israelToday } from "../ui/date-math";
import { EmptyState } from "../ui/empty-state";
import { BackIcon, ChevronIcon, InfoIcon } from "../ui/icons";
import { PercentIcon, RefreshIcon } from "../ui/icons-later";
import { PartsBar } from "../ui/parts-bar";
import { SegmentedControl } from "../ui/segmented-control";
import { DelayedSkeleton, Skeleton } from "../ui/skeleton";
import { readLoanPayments, readLoanRow, type LoanPayment } from "./loan-detail-data";
import { useMemoryLoanStore, type MemoryLoanStore } from "./loan-detail-store";
import { LOAN_PART_BOARD_LABEL, wholeMoney } from "./loan-detail-view-data";
import { companyLoanCurrency, type LoanCurrency } from "./loan-form";
import { useCompanyCurrencyQuery } from "../company-currency";
import { readLoanList } from "./loan-list";
import { loanMonthRange, loansMonth, loansPaid, PAID_PARTS, type LoanPaidEntry, type PaidPeriod } from "./loans-paid";
import { shiftMonthKey } from "../period";
import { List, ListRow } from "../ui/list-row";
import { MonthStepper } from "../ui/month-stepper";
import { StatusMark } from "../ui/status-mark";
import { Amount } from "../ui/amount";
import { BackButton, useGoBack } from "../ui/back";
import { CompactBar } from "../ui/compact-bar";
import { DockSlot, useDockedFilter } from "../ui/dock-filter";
import { FocusTitle } from "../ui/focus-title";
import { GroupHead } from "../ui/group-head";
import { IconButton } from "../ui/icon-button";
import { useScrolledPast } from "../ui/screen-header";
import { TopBand } from "../ui/top-band";

/**
 * `/loans/summary` (the board's Loans · summary): what was paid on the open loans and how much of
 * the debt is left, since the loans started or this year. The loans list's summary card links here;
 * a loan's row opens its page. Read only, so a viewer sees the same page.
 */

/** FLOW-1046: the band bar's height (6 + 52 + 6). */
const BAND_BAR = 64;

/** The switch: since the start, this year, or one month (FLOW-1075). */
export type SummaryPeriod = PaidPeriod | "month";

type SummaryRead =
  | { phase: "loading" }
  | { phase: "error"; retry: () => void; retrying: boolean }
  | { phase: "ready"; entries: LoanPaidEntry[]; currency: LoanCurrency };

/** The company's loans with each open loan's payments, read through the list's and the loan page's own queries (so each is read once). */
function useLiveEntries(companyId: string | null, active: boolean): SummaryRead {
  // FLOW-1298: Home's company-currency read (one key). A failed read stays shekels, as the loans' default always has.
  const home = useCompanyCurrencyQuery(active && companyId != null);
  const currency: LoanCurrency | null = home.data != null ? companyLoanCurrency(home.data) : home.isError ? "ILS" : null;
  const list = useQuery({
    queryKey: ["loans", companyId, "list"],
    enabled: active && companyId != null,
    retry: false,
    queryFn: () => readLoanList(companyId),
  });
  const loans = (list.data?.loans ?? []).map(({ row, balance }) => readLoanRow(row, balance));
  const open = loans.filter((loan) => loan.status === "open" && loan.currency === currency);
  const payments = useQueries({
    queries: open.map((loan) => ({
      queryKey: ["loans", "payments", loan.id],
      enabled: active,
      retry: false,
      queryFn: async (): Promise<LoanPayment[]> => {
        const supabase = getSupabase();
        if (!supabase) throw new Error("supabase");
        const result = await supabase.rpc("mcp_loan_payments", { p_loan_id: loan.id });
        assertNoError(result);
        return readLoanPayments(result.data);
      },
    })),
  });
  const failed = list.isError || payments.some((query) => query.isError);
  if (failed) {
    return {
      phase: "error",
      retrying: home.isFetching || list.isFetching || payments.some((query) => query.isFetching),
      retry: () => {
        void home.refetch();
        void list.refetch();
        for (const query of payments) void query.refetch();
      },
    };
  }
  if (currency == null || list.data == null || payments.some((query) => query.data == null)) return { phase: "loading" };
  const byLoan = new Map(open.map((loan, index) => [loan.id, payments[index]?.data ?? []]));
  return {
    phase: "ready",
    currency,
    entries: loans.map((loan) => ({ loan, payments: byLoan.get(loan.id) ?? [] })),
  };
}

/** A memory store's loans (stories, the dev route, `?preview=1`). */
function storeEntries(store: MemoryLoanStore): LoanPaidEntry[] {
  return store.rows().flatMap((row) => {
    const read = store.read(row.id);
    return read.phase === "ready" ? [{ loan: read.bundle.loan, payments: read.bundle.payments }] : [];
  });
}

export function LoansSummaryScreen({
  store: givenStore,
  currency: givenCurrency = "USD",
  listPath,
  today: givenToday,
  phase,
  period: initialPeriod = "all",
  month: initialMonth,
}: {
  /** Stories, tests and the dev route pass a memory store. Live omits it. */
  store?: MemoryLoanStore;
  /** A store's currency (live reads the company's). */
  currency?: LoanCurrency;
  /** Where Back goes. Default: the list this page sits under. */
  listPath?: string;
  /** Stories pin the day, so "this year" stays put. */
  today?: string;
  /** A story pins the page to loading or error. */
  phase?: "loading" | "error";
  /** The period the switch opens on (the dev route's ?period=year). Default: since the start. */
  period?: SummaryPeriod;
  /** The month the month view opens on ("2026-10"). Default: the latest month with a payment. */
  month?: string;
} = {}) {
  const location = useLocation();
  const search = usePreviewSearch();
  const preview = useHomePreview();
  const [previewStore, setPreviewStore] = useState<MemoryLoanStore | null>(null);
  const wantsPreview = givenStore == null && preview !== "off";
  useEffect(() => {
    if (!wantsPreview) return;
    let current = true;
    void import("../dev/loan-detail-sample").then((sample) => {
      if (current) setPreviewStore(sample.previewLoanStore());
    });
    return () => { current = false; };
  }, [wantsPreview]);
  const store = givenStore ?? (wantsPreview ? previewStore : null);
  useMemoryLoanStore(store);
  const isLive = givenStore == null && !wantsPreview;
  const dashboard = useDashboardQuery(isLive);
  const live = useLiveEntries(dashboard.data?.company_id ?? null, isLive);
  const listBase = location.pathname.replace(/\/summary\/?$/, "");
  const back = listPath ?? `${listBase}${search}`;
  const read: SummaryRead = phase === "loading" || preview === "loading"
    ? { phase: "loading" }
    : phase === "error" || preview === "error" || preview === "error-server"
      ? { phase: "error", retry: () => undefined, retrying: false }
      : store
        ? { phase: "ready", entries: storeEntries(store), currency: wantsPreview ? "ILS" : givenCurrency }
        : wantsPreview || dashboard.isLoading
          ? { phase: "loading" }
          : dashboard.isError
            ? { phase: "error", retry: () => { void dashboard.refetch(); }, retrying: dashboard.isFetching }
            : dashboard.data?.company_id == null ? { phase: "ready", entries: [], currency: "ILS" } : live;
  return (
    <ViewerScope>
      <LoansSummaryBody read={read} period={initialPeriod} month={initialMonth} back={back} search={search} loanHref={(id) => `${listBase}/${encodeURIComponent(id)}${search}`} today={givenToday ?? israelToday()} />
    </ViewerScope>
  );
}

/**
 * FLOW-1046 (V3-LoansSummary, the Overview pattern): the violet band with what was paid in the period, the debt at
 * the start and what is left; the period segment (since the start, or this year), which docks into the band bar;
 * what the payments were made of; then one row per loan with its bar.
 */
function LoansSummaryBody({ read, period: initialPeriod, month: initialMonth, back, search, loanHref, today }: {
  read: SummaryRead;
  period: SummaryPeriod;
  month: string | undefined;
  back: string;
  search: string;
  loanHref: (id: string) => string;
  today: string;
}) {
  const navigate = useNavigate();
  const location = useLocation();
  const goBack = useGoBack();
  // FLOW-1075: the period and the month live in the URL (?period=month&month=2026-09), so Back from a payment restores them.
  const query = new URLSearchParams(location.search);
  const urlPeriod = query.get("period");
  const urlMonth = query.get("month");
  const period: SummaryPeriod = urlPeriod === "all" || urlPeriod === "year" || urlPeriod === "month" ? urlPeriod : initialPeriod;
  const pickedMonth = urlMonth != null && /^\d{4}-\d{2}$/.test(urlMonth) ? urlMonth : initialMonth ?? null;
  const setView = (next: { period: SummaryPeriod; month: string | null }) => {
    const params = new URLSearchParams(location.search);
    params.set("period", next.period);
    if (next.period === "month" && next.month != null) params.set("month", next.month);
    else params.delete("month");
    void navigate({ pathname: location.pathname, search: `?${params.toString()}`, hash: location.hash }, { replace: true, state: location.state as unknown });
  };
  const [bandMark, setBandMark] = useState<HTMLElement | null>(null);
  const barShown = useScrolledPast(bandMark, true, BAND_BAR);
  const { markRef, docked, scrollUnderBar } = useDockedFilter({ barShown, bar: BAND_BAR });
  const year = today.slice(0, 4);
  const summary = read.phase === "ready" ? loansPaid(read.entries, read.currency, period === "year" ? "year" : "all", today) : null;
  // FLOW-1075 (board V3-LoansSummary-MonthA): one month, stepped from the first month with a payment to this one.
  const range = read.phase === "ready" ? loanMonthRange(read.entries, read.currency, today) : null;
  const monthKey = range == null ? null : clampMonth(pickedMonth ?? range.start, range.first, range.last);
  const month = read.phase === "ready" && period === "month" && monthKey != null ? loansMonth(read.entries, read.currency, monthKey) : null;
  const money = (minor: bigint) => (read.phase === "ready" ? wholeMoney(minor, read.currency) : "");
  const totals = month?.totals ?? summary?.totals;
  const totalMinor = month?.totalMinor ?? summary?.totalMinor ?? 0n;
  const totalLabel = month?.totalLabel ?? summary?.totalLabel ?? "";
  const shown = totals == null ? [] : PAID_PARTS.filter(({ part }) => totals[part] > 0n);
  const hasLoans = summary != null && summary.openCount > 0;
  const control = (
    <SegmentedControl<SummaryPeriod>
      label="תקופה"
      showLabel={false}
      tone="band"
      value={period}
      onChange={(next) => {
        setView({ period: next, month: pickedMonth });
        scrollUnderBar();
      }}
      options={[{ value: "all", label: "מההתחלה" }, { value: "year", label: year, numeric: true }, { value: "month", label: "חודש" }]}
    />
  );
  return (
    <div className="ui-loans-sum-page">
      <TopBand
        wordmark={false}
        leading={<BackButton fallback={back} text="הלוואות" onBand />}
        hero={(
          <div className="ui-loans-band">
            <div className="ui-loan-band-name">
              <FocusTitle className="t-sheet">סיכום הלוואות</FocusTitle>
              {summary == null ? null : <p className="ui-loan-band-sub">{summary.sub}</p>}
            </div>
            {/* FLOW-1055 (V3-LoansSummary): the period switch sits in the band, under the title; it docks into the bar. */}
            {/* FLOW-1139: while the summary loads, the band holds its figure and rows as band skeletons (as the loans list's band). */}
            {read.phase === "loading" ? (
              <div className="ui-loans-band-skel" aria-hidden="true">
                <Skeleton tone="band" className="ui-loans-sum-skel-period" />
                <Skeleton tone="band" width="md" />
                <Skeleton tone="band" className="ui-skel-project-num" />
                <Skeleton tone="band" width="lg" />
                <Skeleton tone="band" width="lg" />
              </div>
            ) : null}
            {hasLoans ? (
              <div className="ui-loans-sum-period">
                <span ref={markRef} className="ui-compact-mark" aria-hidden="true" />
                <DockSlot docked={docked}>{control}</DockSlot>
              </div>
            ) : null}
            {hasLoans && month != null && range != null ? (
              <MonthStepper
                earlier={month.key > range.first ? "חודש קודם" : null}
                later={month.key < range.last ? "חודש הבא" : null}
                onBand
                onStep={(delta) => { setView({ period: "month", month: clampMonth(shiftMonthKey(month.key, delta), range.first, range.last) }); }}
              >
                <span className="ui-band-month-name" aria-live="polite">{month.title}</span>
              </MonthStepper>
            ) : null}
            {hasLoans ? (
              <div className="ui-band-fade ui-loans-band-figures">
                <div className="ui-loan-band-balance">
                  <p className="ui-loan-band-label">{totalLabel}</p>
                  <p className="ui-loans-band-figure"><Amount agorot={totalMinor} currency={read.phase === "ready" ? read.currency : "ILS"} size="hero" /></p>
                </div>
                <div className="ui-loans-band-rows">
                  {month == null ? (
                    <p className="ui-loans-band-row">
                      <span className="ui-loans-band-row-label" data-clip-ok="">{summary.startLabel}</span>
                      <bdi dir="ltr">{money(summary.startMinor)}</bdi>
                    </p>
                  ) : (
                    <p className="ui-loans-band-row">
                      <span className="ui-loans-band-row-label" data-clip-ok="">{month.compareLabel}</span>
                      <bdi dir="ltr">{month.deltaMinor == null ? "—" : month.deltaMinor === 0n ? "אותו סכום" : `${month.deltaMinor > 0n ? "+" : "−"}${money(month.deltaMinor > 0n ? month.deltaMinor : -month.deltaMinor)}`}</bdi>
                    </p>
                  )}
                  <p className="ui-loans-band-row">
                    <span className="ui-loans-band-row-label" data-clip-ok="">נשאר לשלם היום</span>
                    <bdi dir="ltr">{money(summary.leftMinor)}</bdi>
                  </p>
                </div>
              </div>
            ) : null}
            <span ref={setBandMark} className="ui-compact-mark" aria-hidden="true" />
          </div>
        )}
      />
      <CompactBar
        title="סיכום הלוואות"
        shown={barShown}
        tone="band"
        start={(
          <IconButton label="חזרה" onBand onClick={() => { goBack(back); }}>
            <BackIcon />
          </IconButton>
        )}
        centre={(
          <span className="ui-compact-bar-centre">
            <span className="ui-compact-bar-centre-title">{summary == null ? "סיכום הלוואות" : `סיכום · ${totalLabel}`}</span>
            <span className="ui-compact-bar-centre-net"><bdi dir="ltr">{summary == null ? "" : money(totalMinor)}</bdi></span>
          </span>
        )}
        end={<span className="ui-loans-bar-slot" aria-hidden="true" />}
        dock={hasLoans ? control : undefined}
        docked={docked}
      />
      <div className="ui-loans-body">
        {read.phase === "loading" ? (
          <DelayedSkeleton offline>
            <LoansSummarySkeleton />
          </DelayedSkeleton>
        ) : read.phase === "error" ? (
          <EmptyState
            icon={<InfoIcon size={36} />}
            title="לא הצלחנו לטעון את הסיכום"
            body="נסו שוב בעוד רגע"
            action={(
              <Button variant="secondary" icon={<RefreshIcon />} busy={read.retrying} onClick={read.retry}>
                ניסיון חוזר
              </Button>
            )}
          />
        ) : !hasLoans ? (
          <EmptyState
            icon={<PercentIcon />}
            title="אין הלוואות פעילות"
            body="כשתהיה הלוואה פעילה, כאן יופיע כמה שולם וכמה נשאר."
            action={<Button variant="secondary" to={back}>לרשימת ההלוואות</Button>}
          />
        ) : (
          <>
            <Card as="section" className="ui-loan-summary ui-loans-sum-paid" aria-label="שולם">
              <h2 className="ui-loans-sum-title">ממה הורכבו התשלומים</h2>
              {shown.length === 0 || totals == null ? null : (
                <PartsBar
                  parts={shown.map(({ part, tone }) => ({ key: part, value: totals[part], tone }))}
                  label={totalLabel}
                  height={8}
                  gap={2}
                  legend={shown.map(({ part }) => ({ key: part, label: LOAN_PART_BOARD_LABEL[part], value: <bdi dir="ltr">{money(totals[part])}</bdi> }))}
                />
              )}
              {(month?.note ?? summary.note) == null ? null : <p className="ui-loans-sum-note">{month?.note ?? summary.note}</p>}
            </Card>
            {month == null || month.payments.length === 0 ? null : (
              <section className="ui-month ui-loans-group" aria-labelledby="loans-sum-month-payments">
                <GroupHead id="loans-sum-month-payments" title={`תשלומי ${month.title}`} summary={`${String(month.payments.length)} · ${money(month.totalMinor)}`} />
                <List layout="flat">
                  {month.payments.map((payment) => (
                    <ListRow
                      key={`${payment.transactionId}:${payment.loanId}`}
                      variant="project"
                      layout="flat"
                      href={`/transactions/${payment.transactionId}${search}`}
                      icon={<StatusMark kind="paid" />}
                      title={payment.loanName}
                      hint={`${payment.date} · ${payment.hint}`}
                      tone={payment.needsReview ? "warning" : undefined}
                      agorot={payment.totalMinor}
                      currency={read.currency}
                    />
                  ))}
                </List>
              </section>
            )}
            {month != null ? null : (
              <section className="ui-month ui-loans-group" aria-labelledby="loans-sum-per-loan">
                <GroupHead id="loans-sum-per-loan" title="לפי הלוואה" summary={`${String(summary.loans.length)} · ${money(summary.totalMinor)}`} />
                <ul className="ui-loans-list">
                  {summary.loans.map((loan) => (
                    <li key={loan.id}>
                      <button
                        type="button"
                        className="ui-loans-row ui-loans-sum-row m-press"
                        onClick={() => { void navigate(loanHref(loan.id)); }}
                        aria-label={[loan.name, money(loan.paidMinor), loan.meta].join(", ")}
                      >
                        <span className="ui-loans-text">
                          <span className="ui-loans-sum-top">
                            <span className="ui-loans-name">{loan.name}</span>{" "}
                            <bdi className="ui-loans-amount" dir="ltr">{money(loan.paidMinor)}</bdi>
                          </span>{" "}
                          <span className="ui-loans-sum-bar" aria-hidden="true">
                            <span style={{ inlineSize: `${String(Math.max(2, loan.percent))}%` }} />
                          </span>
                          <span className="ui-loans-meta">{loan.meta}</span>
                        </span>
                        <span className="ui-loan-term-chevron" aria-hidden="true"><ChevronIcon size={18} /></span>
                      </button>
                    </li>
                  ))}
                </ul>
              </section>
            )}
            {summary.closed == null || month != null ? null : (
              <div className="ui-loans-sum-closed">
                <span className="ui-loans-sum-closed-title">{summary.closed.title}</span>
                <span className="ui-loans-sum-closed-note">{summary.closed.note}</span>
              </div>
            )}
            {month != null ? null : <p className="ui-loans-sum-foot">הסכום ששולם בכל הלוואה כולל קרן, ריבית ונאמנות. ההתקדמות היא כמה מהקרן נפרע.</p>}
          </>
        )}
      </div>
    </div>
  );
}

/**
 * FLOW-1139: the summary's body while it loads, in its shape: the card of what the payments were made of (its
 * title, the parts bar, the legend and the note), then לפי הלוואה with a row per loan (the name and the sum, the
 * loan's bar, the line under it). The page says it is loading in one sr-only line.
 */
function LoansSummarySkeleton() {
  return (
    <div className="ui-loans-sum-skel" aria-busy="true">
      <p className="sr-only" role="status">טוען…</p>
      <section className="ui-loans-sum-skel-card">
        <Skeleton className="ui-loans-sum-skel-title" />
        <span aria-hidden="true" className="ui-skeleton-bar ui-loans-sum-skel-parts" />
        {[0, 1, 2].map((key) => (
          <span key={key} className="ui-loans-sum-skel-line">
            <Skeleton width="sm" />
            <Skeleton width="sm" />
          </span>
        ))}
        <Skeleton width="lg" />
      </section>
      <Skeleton className="ui-loans-sum-skel-title" />
      {[0, 1, 2].map((key) => (
        <span key={key} className="ui-loans-sum-skel-loan">
          <span className="ui-loans-sum-skel-line">
            <Skeleton width="md" />
            <Skeleton width="sm" />
          </span>
          <span aria-hidden="true" className="ui-skeleton-bar ui-loans-sum-skel-track" />
          <Skeleton className="ui-loans-sum-skel-meta" />
        </span>
      ))}
    </div>
  );
}

/** A month key held inside the range the stepper can reach. */
function clampMonth(key: string, first: string, last: string): string {
  return key < first ? first : key > last ? last : key;
}
