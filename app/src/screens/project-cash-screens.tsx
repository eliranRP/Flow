import { scheduleForecastKey } from "../forecast-skip";
import { SwipeRow } from "../ui/swipe-row";
import { formatAmountText, type CashLine, type CashMonths, type ProjectDetail } from "@flow/shared";
import { useState, type ReactNode } from "react";
import { Link } from "react-router-dom";
import { cashMonthKey, cashTitle, shownCashRows } from "../cash";
import { projectCashSummaryRows } from "../project-cash";
import { type MonthPayment, projectLineGroups, type ProjectLinesFilter } from "../project-list";
import { chargeHref } from "../recurring-charge";
import type { ScheduleRow } from "../recurring-schedule";
import { BackButton } from "../ui/back";
import { Amount } from "../ui/amount";
import { AttentionCards } from "../ui/attention-cards";
import { BandOfflineLine } from "../ui/band-states";
import type { BannerRow } from "../ui/banner";
import { CompactBar } from "../ui/compact-bar";
import { DockSlot, useDockedFilter } from "../ui/dock-filter";
import { FocusTitle } from "../ui/focus-title";
import { GroupHead } from "../ui/group-head";
import { FailureLine } from "../ui/empty-state";
import { DocumentIcon } from "../ui/icons";
import { List, ListRow } from "../ui/list-row";
import { DETAIL_BAR, useScrolledPast } from "../ui/screen-header";
import { SegmentedControl } from "../ui/segmented-control";
import { DelayedSkeleton, Skeleton } from "../ui/skeleton";
import { StatusMark } from "../ui/status-mark";
import { TopBand, usePageAtEnd } from "../ui/top-band";
import { israelToday } from "../ui/date-math";
import { reportsTo } from "../reports";
import { loansFigure } from "./project-overview";
import { ProjectEmptyCard, ProjectLinks, type ProjectLink } from "./project-page-cards";
import { LineGroupsSkeleton } from "./project-skeletons";
import type { ProjectInvestment } from "./project-investment-data";

type Project = NonNullable<ProjectDetail>;

const FILTERS: { value: ProjectLinesFilter; label: string; short?: string }[] = [
  { value: "all", label: "הכול" },
  { value: "fixed", label: "קבועים" },
  { value: "left", label: "נותר לשלם", short: "נותר" },
];

/** השקעה והלוואות: הון עצמי בנכס when known, else the loans; null with neither (the row hides). */
export function investmentLoansRow(data: ProjectInvestment, project: Project): { hint?: string; figure?: string } | null {
  const figures = data.isOverhead ? null : data.figures;
  if (figures?.currentEquityMinor != null) {
    return { hint: "הון עצמי בנכס", figure: formatAmountText(figures.currentEquityMinor, figures.currency) };
  }
  const loans = loansFigure(project);
  if (loans != null) return { hint: loans };
  const entered = figures != null
    && (figures.purchaseMinor != null || figures.valueMinor != null || figures.arvMinor != null || figures.rehabMinor !== 0n);
  return entered ? {} : null;
}

/**
 * FLOW-163 (board ReportEntryProject): דוחות on the band, before ⋯. It opens the reports already on
 * this project: the P&L by project (FLOW-1045 sends the old link to /reports/pnl?view=project).
 */
export function ProjectReportsLink({ projectId, search }: { projectId: string; search: string }) {
  return (
    <Link className="ui-band-reports m-press" to={reportsTo("pnl", { kind: "project", id: projectId }, search)}>
      <DocumentIcon size={20} />
      <span>דוחות</span>
    </Link>
  );
}

function magnitude(minor: number | bigint): bigint {
  const value = BigInt(minor);
  return value < 0n ? -value : value;
}

/**
 * FLOW-1081: the project page's swipes out of this month's forecast, as on Home: the keys taken out, the forecast's
 * currency (a charge in another one has no item) and the write (useForecastSkip's).
 */
export type ProjectSkip = {
  skipped: ReadonlySet<string>;
  base: string;
  monthLabel: string;
  set: (key: string, out: boolean, name: string) => void;
};

/** A row that swipes out of this month's forecast ("לא החודש") or back ("החזרה לצפי"), or the row alone. */
function Swipeable({ swipe, children }: { swipe: { label: string; act: () => void } | null; children: ReactNode }) {
  if (swipe == null) return <>{children}</>;
  return <SwipeRow label={swipe.label} onRemove={swipe.act}>{children}</SwipeRow>;
}

/** A recurring charge of the project this month: its mark, its day or arrival in words, and its amount. */
function ChargeRow({ row, search, skippedIn }: { row: ScheduleRow; search: string; /** FLOW-1081: taken out of this month ("נובמבר"). */ skippedIn?: string }) {
  const arrived = row.state === "arrived";
  const late = row.state === "late";
  const minor = magnitude(arrived && row.amount_minor != null ? row.amount_minor : row.typical_amount_minor);
  const day = String(row.typical_day);
  const hint = skippedIn != null
    ? `לא צפוי ב${skippedIn}`
    : arrived
      ? row.direction === "income" ? "התקבל החודש" : "שולם החודש"
      : late ? `באיחור · צפוי ב-${day}` : `צפוי ב-${day}`;
  return (
    <ListRow
      variant="project"
      className={skippedIn != null ? "ui-home-act-skipped" : undefined}
      title={row.party_name}
      hint={row.category_name == null ? hint : `${hint} · ${row.category_name}`}
      icon={<StatusMark kind={arrived ? "paid" : late ? "late" : "due"} />}
      agorot={minor}
      currency={row.currency}
      amountDirection={row.direction === "income" ? "income" : undefined}
      href={chargeHref(row.direction, row.party_id, search, row.project_id)}
    />
  );
}

/**
 * FLOW-1113: one payment of the month: its cash date and categories, its amount "+" and green when money came in.
 * A recurring charge's payment carries the paid mark; any other the dot. FLOW-1156: its hint says "קבוע" too, as the
 * mark is hidden from a screen reader and tells it by its shape alone.
 */
function MonthPaymentRow({ payment, search }: { payment: MonthPayment; search: string }) {
  const date = `${payment.date.slice(8, 10)}/${payment.date.slice(5, 7)}`;
  return (
    <ListRow
      variant="project"
      title={payment.name}
      hint={[date, ...(payment.recurring ? ["קבוע"] : []), ...payment.categories].join(" · ")}
      icon={<StatusMark kind={payment.recurring ? "paid" : "once"} />}
      agorot={magnitude(payment.signedMinor)}
      currency={payment.currency}
      amountDirection={payment.signedMinor > 0n ? "income" : undefined}
      href={`/transactions/${payment.transactionId}${search}`}
    />
  );
}

/**
 * The month's lines' head: the count, and their net, "+" when more came in. FLOW-1156: payments in more than one
 * currency have no one net, so the head says so after the count rather than add up one currency's.
 */
function netSummary(payments: readonly MonthPayment[]): ReactNode {
  const currency = payments[0]?.currency;
  const mixed = payments.some((payment) => payment.currency !== currency);
  // Money in less money out (a credit on an expense is money in).
  const net = payments.reduce((sum, payment) => sum + payment.signedMinor, 0n);
  return (
    <>
      <bdi dir="ltr">{String(payments.length)}</bdi>
      {currency == null ? null : mixed ? " · מטבעות שונים" : <> ·<bdi dir="ltr">{`${net > 0n ? "+" : net < 0n ? "−" : ""}${formatAmountText(net < 0n ? -net : net, currency)}`}</bdi></>}
    </>
  );
}

/** A group's line at the head's end: the count, and the total in its first row's currency. */
function summaryOf(count: number, currency: string | undefined, total: bigint): ReactNode {
  return (
    <>
      <bdi dir="ltr">{String(count)}</bdi>
      {currency == null ? null : <> · <bdi dir="ltr">{formatAmountText(total, currency)}</bdi></>}
    </>
  );
}

/**
 * FLOW-419 (owner's option A "Like Home", decision 0176). The project page is the project's cash, as Home is
 * the company's. FLOW-1044 (board V3-Project): the band stays as it is (the owner: keep the look); under it the
 * Overview pattern: דורש טיפול as row-cards, the kind's card (the budget, the returns or the contract), the
 * links to the investment, the profit since the start and next month, then the month's lines in groups
 * under a segment that docks into the bar.
 */
export function ProjectCashOverview({
  project,
  data,
  search,
  stateLine,
  menu,
  attention = [],
  kindCard,
  links = [],
  fresh = false,
  schedule = [],
  lines = [],
  linesRetry,
  offlineSince = null,
  example,
  now,
  skip,
}: {
  project: Project;
  /** Null while the cash read is still out: the band paints the project's name from its own read. */
  data: NonNullable<CashMonths> | null;
  search: string;
  /** The line under the name for a state other than active ("הסתיים"). */
  stateLine: string | null;
  menu: ReactNode;
  /** Home's attention rows for this project, with what each counts, for the row-cards. */
  attention?: BannerRow[];
  /** FLOW-1044: the kind's card: the budget (renovation), the returns (rental) or the contract (client). */
  kindCard?: ReactNode;
  /** FLOW-1044: the rows under the card. */
  links?: readonly ProjectLink[];
  /** A project with no line, invoice or month yet: the links give way to the empty card. */
  fresh?: boolean;
  /** The company's recurring schedule; the page keeps the project's own rows. Null while it is read. */
  schedule?: readonly ScheduleRow[] | null;
  /** The month's lines of the project, for the one-off group. Null while they are read. */
  lines?: readonly CashLine[] | null;
  /** A failed read of the charges or the lines: its retry line sits above the groups, which then say nothing. */
  linesRetry?: () => void;
  /** FLOW-961: offline, the moment the figures on screen are from; null online. */
  offlineSince?: number | null;
  example?: ReactNode;
  /** Stories and tests pin the month names. */
  now?: Date;
  /** FLOW-1081: the month's charges swipe out of the forecast and back; none for a viewer or a preview. */
  skip?: ProjectSkip;
}) {
  const month = data?.months[0];
  const key = month == null ? null : cashMonthKey(month.month);
  const rows = data == null ? [] : shownCashRows(month, data.base_currency);
  // FLOW-445: once the figure scrolls under the band, the compact bar slides down: Back, "−$X • name", ⋯.
  const [titleEnd, setTitleEnd] = useState<HTMLSpanElement | null>(null);
  // A page too short to scroll the mark under the bar shows it at its bottom. A taller page passes the
  // mark before its bottom, so the mark alone decides there.
  const markPast = useScrolledPast(titleEnd, true, DETAIL_BAR);
  const atEnd = usePageAtEnd();
  const past = markPast || atEnd;
  const { markRef, docked, scrollUnderBar } = useDockedFilter({ barShown: past, bar: DETAIL_BAR });
  const [filter, setFilter] = useState<ProjectLinesFilter>("all");
  const first = rows[0];
  // FLOW-445: נכנס and יצא sit in the band on one line.
  const summaryRows = key == null ? [] : projectCashSummaryRows(project.id, key, rows, search, now);
  const bandRows = summaryRows.filter((row) => row.id === "in" || row.id === "out");
  const groups = projectLineGroups(schedule ?? [], lines ?? [], project.id, filter);
  // FLOW-1138: until the cash, the charges and the lines are in, the groups' place holds their skeleton, not "none yet".
  const linesLoading = linesRetry == null && (data == null || schedule == null || lines == null);
  // FLOW-1081: a charge taken out of this month's forecast moves from נותר לשלם to הוצא מהצפי, out of its total.
  const keyOf = (row: ScheduleRow) => (skip == null || schedule == null ? undefined : scheduleForecastKey(schedule, row, skip.base));
  const isSkipped = (row: ScheduleRow) => {
    const key = keyOf(row);
    return key != null && skip != null && skip.skipped.has(key);
  };
  const left = groups.left.filter((row) => !isSkipped(row));
  const skippedRows = groups.left.filter(isSkipped);
  const swipeOf = (row: ScheduleRow, out: boolean) => {
    const key = keyOf(row);
    if (skip == null || key == null) return null;
    return { label: out ? "לא החודש" : "החזרה לצפי", act: () => { skip.set(key, out, row.party_name); } };
  };
  const control = (
    <SegmentedControl
      label="סינון תנועות החודש"
      showLabel={false}
      value={filter}
      options={FILTERS}
      onChange={(next) => {
        setFilter(next);
        scrollUnderBar();
      }}
    />
  );
  const chargeTotal = (charges: readonly ScheduleRow[]) => charges
    .filter((row) => row.currency === charges[0]?.currency)
    .reduce((sum, row) => sum + magnitude(row.state === "arrived" && row.amount_minor != null ? row.amount_minor : row.typical_amount_minor), 0n);
  const hasLines = groups.left.length > 0 || groups.paid.length > 0 || groups.payments.length > 0;
  return (
    <div className="ui-project-cash ui-project-page flex min-h-full flex-1 flex-col">
      <TopBand
        wordmark={false}
        example={example}
        leading={<BackButton fallback={`/projects${search}`} text="פרויקטים" onBand />}
        trailing={(
          <div className="ui-project-band-end">
            <ProjectReportsLink projectId={project.id} search={search} />
            {menu}
          </div>
        )}
        heroClassName="ui-band-hero-project"
        hero={
          <>
            <FocusTitle className="t-title">{project.name}</FocusTitle>
            {stateLine == null ? null : <p className="t-line2">{stateLine}</p>}
            {offlineSince == null ? null : <BandOfflineLine since={offlineSince} />}
            <p className="ui-band-label t-line2">{key == null ? "תזרים" : `${cashTitle(key, now)}${key === israelToday(now).slice(0, 7) ? " · עד היום" : ""}`}</p>
            {data == null ? (
              <Skeleton tone="band" className="ui-skel-project-num" />
            ) : (
              <div className="ui-project-profits t-detail">
                {rows.map((row, index) => (
                  <p key={row.currency}>
                    {/* As on Home: the band's figure is whole, short from 100K, and steps down until it fits. */}
                    <Amount agorot={row.net_minor} currency={row.currency} loss={row.net_minor < 0n} direction={row.net_minor > 0n ? "income" : undefined} size={index > 0 ? "display" : "hero"} compact />
                  </p>
                ))}
              </div>
            )}
            {bandRows.length === 0 ? null : (
              <div className="ui-project-band-pair">
                {bandRows.map((row) => (
                  <Link key={row.id} to={row.href ?? "#"} className="ui-band-row-link m-press" aria-label={row.name}>
                    <span className="ui-band-row-label">{row.id === "in" ? "נכנס" : "יצא"}</span>
                    <span className="ui-band-row-amount">
                      {row.amounts.map((amount) => (
                        <Amount key={amount.currency} agorot={amount.minor} currency={amount.currency} size="list" />
                      ))}
                    </span>
                  </Link>
                ))}
              </div>
            )}
            <span ref={setTitleEnd} className="ui-compact-mark" aria-hidden="true" />
          </>
        }
      />
      <CompactBar
        title={project.name}
        figureFirst
        figure={first == null ? undefined : <Amount agorot={first.net_minor} currency={first.currency} loss={first.net_minor < 0n} presentation="detail" />}
        backTo={`/projects${search}`}
        size="detail"
        shown={past}
        actions={menu}
        dock={control}
        docked={docked}
      />
      <div className="ui-project-stack">
        <AttentionCards rows={attention} storageKey={`project:${project.id}`} />
        {kindCard}
        {fresh ? <ProjectEmptyCard /> : <ProjectLinks links={links} />}
      </div>
      {fresh ? null : (
        <div className="ui-project-lines">
          <span ref={markRef} className="ui-compact-mark" aria-hidden="true" />
          <div className="ui-page-pad ui-project-lines-filter">
            <DockSlot docked={docked}>{control}</DockSlot>
          </div>
          {linesRetry == null ? null : <FailureLine offline={!navigator.onLine} onRetry={linesRetry} />}
          {linesLoading ? <DelayedSkeleton><LineGroupsSkeleton /></DelayedSkeleton> : null}
          {hasLines || linesRetry != null || linesLoading ? null : <p className="ui-page-pad ui-project-lines-none t-line2">{filter === "left" ? "אין מה לשלם עוד החודש." : "אין עדיין תנועות החודש."}</p>}
          {left.length === 0 ? null : (
            <section className="ui-month" aria-labelledby={`project-left-${project.id}`}>
              <GroupHead id={`project-left-${project.id}`} title="נותר לשלם" summary={summaryOf(left.length, left[0]?.currency, chargeTotal(left))} />
              <List>
                {left.map((row) => (
                  <Swipeable key={`${row.direction}:${row.party_id}:${row.currency}`} swipe={swipeOf(row, true)}>
                    <ChargeRow row={row} search={search} />
                  </Swipeable>
                ))}
              </List>
            </section>
          )}
          {skip == null || skippedRows.length === 0 ? null : (
            <section className="ui-month" aria-labelledby={`project-skipped-${project.id}`}>
              <GroupHead id={`project-skipped-${project.id}`} title="הוצא מהצפי" summary={<><bdi dir="ltr">{String(skippedRows.length)}</bdi> · לא בצפי של החודש</>} />
              <List>
                {skippedRows.map((row) => (
                  <Swipeable key={`${row.direction}:${row.party_id}:${row.currency}`} swipe={swipeOf(row, false)}>
                    <ChargeRow row={row} search={search} skippedIn={skip.monthLabel} />
                  </Swipeable>
                ))}
              </List>
            </section>
          )}
          {groups.paid.length === 0 ? null : (
            <section className="ui-month" aria-labelledby={`project-paid-${project.id}`}>
              <GroupHead id={`project-paid-${project.id}`} title="קבועים ששולמו" summary={summaryOf(groups.paid.length, groups.paid[0]?.currency, chargeTotal(groups.paid))} />
              <List>{groups.paid.map((row) => <ChargeRow key={`${row.direction}:${row.party_id}`} row={row} search={search} />)}</List>
            </section>
          )}
          {groups.payments.length === 0 ? null : (
            <section className="ui-month" aria-labelledby={`project-month-lines-${project.id}`}>
              <GroupHead id={`project-month-lines-${project.id}`} title="תנועות החודש" summary={netSummary(groups.payments)} />
              <List>{groups.payments.map((payment) => <MonthPaymentRow key={payment.key} payment={payment} search={search} />)}</List>
            </section>
          )}
        </div>
      )}
    </div>
  );
}
