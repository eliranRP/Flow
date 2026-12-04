import { useState } from "react";
import { Link } from "react-router-dom";
import { Amount } from "../ui/amount";
import { AttentionCards, countTag } from "../ui/attention-cards";
import { BandOfflineLine, PageLoadFailed } from "../ui/band-states";
import type { BannerRow } from "../ui/banner";
import { Button } from "../ui/button";
import { CompactBar } from "../ui/compact-bar";
import { DockSlot, useDockedFilter } from "../ui/dock-filter";
import { EmptyState } from "../ui/empty-state";
import { GroupHead } from "../ui/group-head";
import { IconButton } from "../ui/icon-button";
import { AlertIcon, ChevronIcon, PlusIcon } from "../ui/icons";
import { PercentIcon } from "../ui/icons-later";
import { List, ListRow, WholeHint } from "../ui/list-row";
import { PartsBar } from "../ui/parts-bar";
import { useScrolledPast } from "../ui/screen-header";
import { SegmentedControl } from "../ui/segmented-control";
import { DelayedSkeleton, Skeleton } from "../ui/skeleton";
import { LoansSkeleton } from "../ui/screen-skeletons";
import { StatusMark } from "../ui/status-mark";
import { TopBand } from "../ui/top-band";
import { LOAN_KIND_LIST_LABEL, LOAN_STATUS_LABEL } from "./loan-copy";
import { formatLoanMoney, type LoanCurrency } from "./loan-form";
import { dayMonth, monthYear, wholeMoney } from "./loan-detail-view-data";
import { groupLoans, isClosedLoan, splitLoanGroups, type LoanKindGroup, type LoanListRow } from "./loan-list";
import { LOANS_EMPTY_OWNER, LOANS_EMPTY_TITLE, LOANS_EMPTY_VIEWER, LOANS_ERROR_TITLE, type LoansHostCtx } from "./loans-host";
import { percentOf } from "./loans-paid";

/** FLOW-1046: the band bar's height (6 + 52 + 6), the docking hook's `bar`. */
const BAND_BAR = 64;

export type LoansFilter = "open" | "closed";

function money(minor: bigint, currency: string): string {
  return wholeMoney(minor, currency === "USD" ? "USD" : "ILS");
}

/**
 * FLOW-1046: one row's line under its name. Open: ממתין לבדיקה first when payments wait, then the next payment
 * ("הבא 20/11 · $5,240", or בלי תשלום קבוע for a loan with no schedule), then the project. Closed: how and when
 * it ended ("נפרעה 08/2026"), then the project. The kind is the group's head, so a row in a group leaves it out;
 * FLOW-1410: a row outside a group (`withKind`) says its kind first, after ממתין לבדיקה ("פריסה רגילה · הבא 01/01").
 * FLOW-1339: with today's outlooks not known (`outlooksUnknown`), the next-payment part is left out: an unknown is not a "none". A demand loan keeps "בלי תשלום קבוע": it never has a schedule.
 */
export function loanRowHint(row: LoanListRow, withKind = false): string {
  return loanRowHintParts(row, withKind).map((part) => part.text).join(" · ");
}

/** The hint's parts: the next payment's date and amount are one part, shown whole or dropped together (FLOW-1338). */
function loanRowHintParts(row: LoanListRow, withKind: boolean): Array<{ text: string; whole?: true }> {
  const project = row.projectName ?? "בלי פרויקט";
  const kind = withKind ? [{ text: LOAN_KIND_LIST_LABEL[row.kind ?? "amortizing"] }] : [];
  if (isClosedLoan(row)) {
    const label = row.status == null ? "" : LOAN_STATUS_LABEL[row.status];
    const when = row.closedOn == null || row.closedOn === "" ? label : `${label} ${monthYear(row.closedOn)}`;
    return [...kind, { text: when }, { text: project }];
  }
  const next = row.next != null
    ? [{ text: `הבא ${dayMonth(row.next.dueDate)} · ${money(row.next.amountMinor, row.currency)}`, whole: true as const }]
    : row.outlooksUnknown && row.kind !== "demand" ? [] : [{ text: "בלי תשלום קבוע" }];
  return [...(row.flaggedParts > 0 ? [{ text: "ממתין לבדיקה" }] : []), ...kind, ...next, { text: project }];
}

/**
 * FLOW-1046, FLOW-1258: the list's דורש טיפול cards. A loan with a late payment first (the more urgent), then a loan
 * whose payments wait for a check (the loan Jev filled from the bank, or a payment it split). Late: a scheduled date past its grace with no
 * payment recorded for it (latePayment). A payment merely due soon is not a card; the band shows the next one.
 * Each is keyed by what it counts, so a hidden card comes back when the count or the late date changes.
 */
export function loansAttention(rows: readonly LoanListRow[], loanHref: (id: string) => string): BannerRow[] {
  const open = groupLoans(rows).open;
  const checks: BannerRow[] = open.filter((row) => row.flaggedParts > 0).map((row) => ({
    id: `check:${row.id}`,
    to: loanHref(row.id),
    // FLOW-1351: the loan's name first, so two cards are told apart; the count is what a narrow line may cut.
    title: `${row.name} · ${row.flaggedParts === 1 ? "תשלום אחד" : `${String(row.flaggedParts)} תשלומים`} לבדיקה`,
    // FLOW-1097: under 360px "לבדיקה" and the count; the loan is on the page the card opens.
    short: "לבדיקה",
    tag: countTag(row.flaggedParts, "תשלום אחד", "תשלומים"),
    icon: <AlertIcon size={20} />,
    dismissKey: `check:${String(row.flaggedParts)}`,
  }));
  const late: BannerRow[] = open.flatMap((row) => row.lateOn == null ? [] : [{
    id: `late:${row.id}`,
    to: loanHref(row.id),
    // FLOW-1351: the loan's name first, as the check card does; the state is what a narrow line may cut. The date and
    // amount are on the loan's page. Under 360px the loan and באיחור.
    title: `${row.name} · תשלום באיחור`,
    short: row.name,
    tag: "באיחור",
    icon: <AlertIcon size={20} />,
    dismissKey: `late:${row.lateOn}`,
  }]);
  return [...late, ...checks];
}

/** A group head's summary: the count, and the balances (one per currency). */
function groupSummary(group: LoanKindGroup): string {
  return [String(group.rows.length), ...group.totals.map((total) => money(total.minor, total.currency))].join(" · ");
}

/** The band's figures: the open loans' balance in the company's currency, the next payment and the month's payments. */
type BandFigures = {
  count: number;
  leftMinor: bigint;
  /** The open loans' principal at the start; null for a sample without a summary. */
  principalMinor: bigint | null;
  monthlyMinor: bigint | null;
  next: { name: string; dueDate: string; amountMinor: bigint } | null;
};

function bandFigures(ctx: LoansHostCtx, open: readonly LoanListRow[], currency: LoanCurrency): BandFigures {
  if (ctx.summary != null) {
    const next = ctx.summary.next;
    return {
      count: ctx.summary.openCount,
      leftMinor: ctx.summary.totalBalanceMinor,
      principalMinor: ctx.summary.principalMinor,
      monthlyMinor: ctx.summary.monthlyMinor,
      next: next == null ? null : { name: next.lenderName, dueDate: next.dueDate, amountMinor: next.amountMinor },
    };
  }
  // A sample without a summary: the rows' own balances and next payments.
  const mine = open.filter((row) => row.currency === currency);
  const first = mine.filter((row) => row.next != null).sort((a, b) => ((a.next?.dueDate ?? "") < (b.next?.dueDate ?? "") ? -1 : 1))[0];
  return {
    count: mine.length,
    leftMinor: mine.reduce((sum, row) => sum + row.balanceMinor, 0n),
    principalMinor: null,
    monthlyMinor: null,
    next: first?.next == null ? null : { name: first.name, dueDate: first.next.dueDate, amountMinor: first.next.amountMinor },
  };
}

/**
 * FLOW-1055 (V3-Loans): the band's paid line under the figure, as the loan page draws it: the principal's progress
 * (8px) and "נפרע 12% · $68,591 מתוך $590,000".
 */
export function BandPaid({ principalMinor, leftMinor, currency }: { principalMinor: bigint; leftMinor: bigint; currency: string }) {
  const paid = principalMinor > leftMinor ? principalMinor - leftMinor : 0n;
  return (
    <div className="ui-loans-band-paid">
      <PartsBar parts={[{ key: "paid", value: paid, tone: "band-past" }]} total={principalMinor} height={8} label="נפרע מהקרן" />
      <p className="ui-loan-band-caption">
        {`נפרע ${String(percentOf(paid, principalMinor))}% · `}
        <bdi dir="ltr">{money(paid, currency)}</bdi>
        {" מתוך "}
        <bdi dir="ltr">{money(principalMinor, currency)}</bdi>
      </p>
    </div>
  );
}

function LoanRow({ row, withKind, onOpen }: { row: LoanListRow; withKind: boolean; onOpen: (id: string) => void }) {
  const hint = loanRowHint(row, withKind);
  const closed = isClosedLoan(row);
  return (
    <ListRow
      variant="project"
      layout="flat"
      title={row.name}
      hintParts={loanRowHintParts(row, withKind).map((part) => (part.whole ? <WholeHint>{part.text}</WholeHint> : part.text))}
      tone={row.flaggedParts > 0 && !closed ? "warning" : undefined}
      icon={closed ? <StatusMark kind="paid" /> : row.next == null ? undefined : <StatusMark kind={row.lateOn != null ? "late" : "due"} />}
      agorot={row.balanceMinor}
      currency={row.currency}
      label={[row.name, formatLoanMoney(row.balanceMinor, row.currency === "USD" ? "USD" : "ILS"), hint].join(", ")}
      onClick={() => { onOpen(row.id); }}
    />
  );
}

/**
 * FLOW-1046 (V3-Loans, the Overview pattern): the violet band with what is left to pay (it opens the summary)
 * and + for a new loan; דורש טיפול; the פעילות / נסגרו segment, which docks into the band bar; then the rows.
 * FLOW-1410: a kind with two or more loans is a group under a one-line sticky head; the other loans follow in a
 * headless list that says each kind in its hint, so with no such kind the list is flat. `closedOpen` opens on נסגרו (the dev fixture's ?closed=1).
 */
export function LoansList({ ctx, closedOpen = false }: { ctx: LoansHostCtx; closedOpen?: boolean }) {
  const [filter, setFilter] = useState<LoansFilter>(closedOpen ? "closed" : "open");
  const [bandMark, setBandMark] = useState<HTMLElement | null>(null);
  const barShown = useScrolledPast(bandMark, true, BAND_BAR);
  const { markRef, docked, scrollUnderBar } = useDockedFilter({ barShown, bar: BAND_BAR });
  const { open, closed } = groupLoans(ctx.rows);
  const ready = !ctx.loading && !ctx.failed;
  const currency = ctx.currency ?? "ILS";
  const figures = bandFigures(ctx, open, currency);
  const shownRows = filter === "open" ? open : closed;
  const { groups, flat } = splitLoanGroups(shownRows);
  const left = <Amount agorot={figures.leftMinor} currency={currency} presentation="detail" />;
  const control = (onBand: boolean) => (
    <SegmentedControl<LoansFilter>
      label="סינון הלוואות"
      showLabel={false}
      tone={onBand ? "band" : "page"}
      value={filter}
      options={[
        { value: "open", label: `פעילות · ${String(open.length)}` },
        { value: "closed", label: `נסגרו · ${String(closed.length)}` },
      ]}
      onChange={(next) => {
        setFilter(next);
        scrollUnderBar();
      }}
    />
  );
  // A failed read is not a page with a live primary action (CHECKLIST): + hides there.
  const add = ctx.holdWrites || ctx.failed ? null : (
    <IconButton label="הלוואה חדשה" onBand onClick={ctx.openNew} ref={ctx.newRef}>
      <PlusIcon />
    </IconButton>
  );
  const hasRows = ctx.rows.length > 0;
  return (
    <div className="ui-loans-screen">
      <TopBand
        wordmark={false}
        leading={<h1 className="ui-loans-band-title t-sheet">הלוואות</h1>}
        trailing={add}
        hero={ctx.loading ? (
          <div className="ui-loans-band-skel" aria-hidden="true">
            <Skeleton tone="band" width="md" />
            <Skeleton tone="band" className="ui-skel-project-num" />
          </div>
        ) : ready && hasRows && ctx.currency != null ? (
          <div className="ui-loans-band ui-band-fade">
            <Link className="ui-loans-band-link m-press" to={ctx.summaryHref}>
              <span className="ui-loans-band-label">
                {`נשאר לשלם · ${String(figures.count)} הלוואות`}
                <ChevronIcon size={16} />
              </span>
              <span className="ui-loans-band-figure">
                <Amount agorot={figures.leftMinor} currency={currency} size="hero" />
              </span>
            </Link>
            {figures.principalMinor == null || figures.principalMinor <= 0n ? null : (
              <BandPaid principalMinor={figures.principalMinor} leftMinor={figures.leftMinor} currency={currency} />
            )}
            <div className="ui-loans-band-rows">
              {figures.next == null ? null : (
                <p className="ui-loans-band-row">
                  <span className="ui-loans-band-row-label" data-clip-ok="">{`התשלום הבא · ${figures.next.name} · ${dayMonth(figures.next.dueDate)}`}</span>
                  <bdi dir="ltr">{money(figures.next.amountMinor, currency)}</bdi>
                </p>
              )}
              {figures.monthlyMinor == null ? null : (
                <p className="ui-loans-band-row">
                  <span className="ui-loans-band-row-label" data-clip-ok="">תשלומים בחודש</span>
                  <bdi dir="ltr">{money(figures.monthlyMinor, currency)}</bdi>
                </p>
              )}
            </div>
            <span ref={setBandMark} className="ui-compact-mark" aria-hidden="true" />
          </div>
        ) : null}
      />
      <CompactBar
        title="הלוואות"
        shown={barShown}
        tone="band"
        start={<span className="ui-loans-bar-slot" aria-hidden="true" />}
        centre={(
          <Link className="ui-compact-bar-centre" to={ctx.summaryHref}>
            <span className="ui-compact-bar-centre-title">הלוואות · נשאר לשלם</span>
            <span className="ui-compact-bar-centre-net">{left}</span>
          </Link>
        )}
        end={add ?? <span className="ui-loans-bar-slot" aria-hidden="true" />}
        dock={hasRows ? control(true) : undefined}
        docked={docked}
      />
      <div className="ui-loans-body">
        {ctx.loading ? (
          <DelayedSkeleton offline>
            <LoansSkeleton />
          </DelayedSkeleton>
        ) : ctx.failed ? (
          // FLOW-962: Home v2's failure (what happened, נסו שוב, צריך עזרה?), as a card.
          <PageLoadFailed title={LOANS_ERROR_TITLE} offline={ctx.offline} onRetry={ctx.retry} />
        ) : (
          <>
            {ctx.offlineSince == null ? null : <BandOfflineLine since={ctx.offlineSince} onPage />}
            <AttentionCards rows={loansAttention(ctx.rows, ctx.loanHref)} storageKey="loans" />
            {hasRows ? (
              <>
                <span ref={markRef} className="ui-compact-mark" aria-hidden="true" />
                <DockSlot docked={docked}>{control(false)}</DockSlot>
              </>
            ) : null}
            {filter === "open" && ctx.empty ? (
              <EmptyState
                icon={<PercentIcon />}
                title={LOANS_EMPTY_TITLE}
                body={ctx.holdWrites ? LOANS_EMPTY_VIEWER : LOANS_EMPTY_OWNER}
                action={ctx.holdWrites ? undefined : (
                  <Button buttonRef={ctx.emptyRef} onClick={ctx.openNew}>
                    הוספת הלוואה
                  </Button>
                )}
              />
            ) : null}
            {filter === "closed" && closed.length === 0 ? (
              <EmptyState icon={<PercentIcon />} title="אין הלוואות שנסגרו" body="הלוואה שתיסגר תעבור לכאן, עם איך ומתי נסגרה." />
            ) : null}
            {groups.map((group) => (
              <section key={group.kind} className="ui-month ui-loans-group" aria-labelledby={`loans-${filter}-${group.kind}`}>
                <GroupHead id={`loans-${filter}-${group.kind}`} title={group.title} summary={groupSummary(group)} />
                <List layout="flat">
                  {group.rows.map((row) => <LoanRow key={row.id} row={row} withKind={false} onOpen={ctx.openLoan} />)}
                </List>
              </section>
            ))}
            {flat.length === 0 ? null : (
              <section className="ui-month ui-loans-group ui-loans-group-loose" aria-label={filter === "open" ? "הלוואות פעילות" : "הלוואות שנסגרו"}>
                <List layout="flat">
                  {flat.map((row) => <LoanRow key={row.id} row={row} withKind onOpen={ctx.openLoan} />)}
                </List>
              </section>
            )}
          </>
        )}
      </div>
    </div>
  );
}
