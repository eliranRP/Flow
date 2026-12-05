import "../ui/lazy.css";
import { computeMemberShare } from "@flow/shared";
import { useEffect, useMemo, useState, type ReactNode } from "react";
import { Link, Navigate, useLocation, useNavigate } from "react-router-dom";
import { usePreviewSearch, useHomePreview } from "../preview";
import { screenPhase } from "../query-phase";
import {
  balanceEmpty,
  equityTotal,
  periodOf,
  pnlChipLabel,
  pnlRange,
  statementEmpty,
  writePeriod,
  type BalanceSheet,
  type PnlPeriod,
  type Statement,
} from "../reports";
import { balancePath, legacyReportsTarget, pnlPath, shareStateOf } from "../report-views";
import { Amount } from "../ui/amount";
import { BandOfflineLine, PageLoadFailed, useOnline } from "../ui/band-states";
import { Button } from "../ui/button";
import { Card } from "../ui/card";
import { israelToday } from "../ui/date-math";
import { EmptyState, FailureLine } from "../ui/empty-state";
import { CalendarIcon, ChevronDownIcon, ChevronIcon, DocumentIcon, ProjectsIcon } from "../ui/icons";
import { BuildingIcon } from "../ui/icons-later";
import { List, ListRow } from "../ui/list-row";
import { ScreenHeader } from "../ui/screen-header";
import type { ScreenPhase } from "../ui/screen-phase";
import { Skeleton } from "../ui/skeleton";
import { useMemberReport, type MemberReportRead } from "../use-member-report";
import { useBalanceAt, usePnl } from "../use-reports";
import { ReportShareSheet } from "./report-share-sheet";
import { PnlPeriodSheet, useLatePick } from "./reports-sheets";

/** The hub's reads. */
export type HubRead = "statement" | "byProject" | "balance" | "member";

/** A fixture: today, and the hub's reads as they would come back (`failed`: the reads that failed). */
export type HubSample = {
  today: string;
  statement?: Statement;
  byProject?: Statement;
  balance?: BalanceSheet;
  /** FLOW-1118: the member share report's read; no card when left out. */
  member?: MemberReportRead;
  phase?: ScreenPhase;
  offlineSince?: number;
  failed?: readonly HubRead[];
};

/** A card's muted line: its two other figures, each under its name ("הכנסות $96,000 · הוצאות $67,000"). */
function Sub({ first, second }: { first: [label: string, amount: ReactNode]; second: [label: string, amount: ReactNode] }) {
  return <span className="ui-rep-hub-sub">{`${first[0]} `}{first[1]}{` · ${second[0]} `}{second[1]}</span>;
}

/** A report's card while its read is out: the card's shape in skeletons. */
function ReportCardSkeleton() {
  return (
    <Card className="ui-rep-hub-card">
      <Skeleton width="sm" />
      <Skeleton width="md" hero />
      <Skeleton width="lg" />
    </Card>
  );
}

/** A report's card when its read failed: the report's name and a retry line. The rest of the hub stays. */
function ReportCardFailed({ title, offline, onRetry }: { title: string; offline: boolean; onRetry: () => void }) {
  return (
    <Card className="ui-rep-hub-card">
      <span className="ui-rep-hub-title t-body">{title}</span>
      <FailureLine offline={offline} onRetry={onRetry} />
    </Card>
  );
}

/**
 * One report's card (FLOW-1411): its name, the figure's name, the one figure and a muted line with the two
 * figures behind it. No chart, no inner line. The whole card opens it.
 */
function ReportCard({ to, title, label, figure, sub }: { to: string; title: string; label: string; figure: ReactNode; sub: ReactNode }) {
  return (
    <Card className="ui-rep-hub-card">
      <Link to={to} className="ui-rep-hub-link m-press">
        <span className="ui-rep-hub-title">
          <span className="t-body">{title}</span>
          <ChevronIcon size={18} />
        </span>
        <span className="ui-rep-hub-figure">
          <span className="ui-rep-hub-label">{label}</span>
          <span className="t-card">{figure}</span>
        </span>
        {sub}
      </Link>
    </Card>
  );
}

/**
 * FLOW-1118: דוח שותף's card. The first member's share if every property is sold, then the company's net and
 * the refinance figure; before ownership is set, the company's net. No card for a company with no property
 * to count.
 */
function MemberCard({ read, to }: { read: MemberReportRead; to: string }) {
  const r = computeMemberShare(read.config, read.properties, read.treasuryYields, read.loans);
  if (r.properties.length === 0 || r.currency == null) return null;
  const first = r.members[0];
  // FLOW-1124: a member's total from a sale, their part of the equity and their own loans back.
  const figure = first?.saleTotalMinor ?? r.totals.equityMinor;
  // FLOW-1129: as the report's band, the member's part of the cash freed plus their loans a refinance pays off.
  const refinance = first?.refiTotalMinor ?? r.totals.cashOutMinor;
  const ownership = first?.ownershipBp ?? 10_000;
  return (
    <ReportCard
      to={to}
      title="דוח שותף"
      label={first == null ? "הון נקי של החברה · אם מוכרים הכל" : `סה״כ ל־${first.name} (${String(ownership / 100)}%) · אם מוכרים הכל`}
      figure={<Amount agorot={figure} currency={r.currency} loss={figure < 0n} size="card" />}
      sub={<Sub first={["הון נקי לכולם", <Amount key="equity" agorot={r.totals.equityMinor} currency={r.currency} loss={r.totals.equityMinor < 0n} />]} second={["בריפייננס", <Amount key="refi" agorot={refinance} currency={r.currency} income />]} />}
    />
  );
}

/**
 * FLOW-1045 (board V3-Reports, the Hub pattern): the reports tab. The page title with the period chip, then
 * one card for each report (the profit for the period, the equity as of today), each with its one figure and
 * a muted line, then "פירוקים": the P&L by project and by month and the balance sheet by project. Each card
 * draws from its own read: while a read is out its card is a skeleton, and a failed read shows a retry line
 * in its card while the rest of the hub stays.
 */
export function ReportsHubScreen({ sample }: { sample?: HubSample } = {}) {
  const location = useLocation();
  const navigate = useNavigate();
  const preview = useHomePreview();
  const search = usePreviewSearch();
  const online = useOnline();
  const today = sample?.today ?? israelToday();
  const period = useMemo(() => periodOf(new URLSearchParams(location.search)), [location.search]);
  const live = sample == null;
  const range = pnlRange(period, today);
  const [shareOpen, setShareOpen] = useState(false);
  const statementRead = usePnl(range, null, false, live);
  const balanceRead = useBalanceAt(today, null, live);
  const memberQuery = useMemberReport(live);
  // FLOW-1428 (owner, 2026-12-05: "Load it after the cards"): the by-project P&L (about 140 KB) is not drawn by the first view (it feeds the share
  // sheet's project list and "לפי פרויקט", which are opened later), so it starts once the cards' own reads have their data (or failed) and none is
  // still out, or at once when the share sheet opens. Once started for a period it stays on, so a refetch of the dashboard reads while the hub is
  // open refetches it with the rest, as before. A new period waits for its own cards again. Accepted trade-off (owner, 2026-12-05): a tap on "רווח והפסד לפי פרויקט"
  // or the share sheet opened in the hub's first second, before the cards have loaded, shows that page's skeleton (or the sheet's "כל הפרויקטים" toggle) up to one read later than on main.
  const cardsSettled = [statementRead, balanceRead].every((read) => (read.data !== undefined || read.failed) && !read.fetching)
    && (memberQuery.data !== undefined || memberQuery.isError) && !memberQuery.isFetching;
  const rangeKey = `${range.from ?? ""}|${range.to ?? ""}`;
  const [startedFor, setStartedFor] = useState<string | null>(null);
  useEffect(() => {
    if (live && cardsSettled) setStartedFor(rangeKey);
  }, [live, cardsSettled, rangeKey]);
  const byProjectRead = usePnl(range, null, true, live && (shareOpen || startedFor === rangeKey));
  const statement = live ? statementRead.data : sample.statement;
  const byProject = live ? byProjectRead.data : sample.byProject;
  const balance = live ? balanceRead.data : sample.balance;
  const member = live ? memberQuery.data : sample.member;
  const memberFailed = live ? memberQuery.isError : sample.failed?.includes("member") ?? false;
  const failedOf = (name: HubRead, read: { failed: boolean }) => (live ? read.failed : sample.failed?.includes(name) ?? false);
  const statementFailed = failedOf("statement", statementRead);
  const byProjectFailed = failedOf("byProject", byProjectRead);
  const balanceFailed = failedOf("balance", balanceRead);
  // The whole hub fails only when nothing came back; one failed read keeps the rest (its card shows the retry).
  const allFailed = statementFailed && balanceFailed && statement == null && balance == null;
  const phase: ScreenPhase = sample?.phase ?? (live && preview !== "off" ? screenPhase(preview) : allFailed ? { kind: "error", offline: !online } : { kind: "ready" });
  const offlineSince = sample != null ? (sample.offlineSince ?? null) : !online && preview === "off" ? (statementRead.readAt || null) : null;
  const pick = useLatePick<PnlPeriod>((next) => {
    const params = new URLSearchParams(search.replace(/^\?/, ""));
    writePeriod(params, next);
    const text = params.toString();
    void navigate({ pathname: "/reports", search: text === "" ? "" : `?${text}` }, { replace: true });
  });

  // The board's period button: an outlined pill, 15/500, with its chevron (V3-Reports).
  const chip = (
    <button type="button" className="ui-rep-hub-period m-press" aria-haspopup="dialog" onClick={() => { pick.setOpen(true); }}>
      <span className="ui-rep-hub-period-label" data-clip-ok="">{pnlChipLabel(period, today)}</span>
      <ChevronDownIcon size={14} />
    </button>
  );
  const header = <ScreenHeader layout="stacked" title="דוחות" titleAside={chip} />;
  const pnlTo = (view: "category" | "project" | "month") => pnlPath({ period, view, drill: null }, search);
  const balanceTo = (view: "assets" | "project") => balancePath({ asOf: { kind: "today" }, view, project: null }, search);

  const offline = !online;
  let body;
  if (phase.kind === "loading") {
    body = (
      <>
        <ReportCardSkeleton />
        <ReportCardSkeleton />
      </>
    );
  } else if (phase.kind === "error") {
    body = <PageLoadFailed title="הדוחות לא נטענו" offline={phase.offline} onRetry={() => { statementRead.refetch(); balanceRead.refetch(); }} />;
  } else if (phase.kind === "empty" || (statement != null && balance != null && statementEmpty(statement) && balanceEmpty(balance))) {
    body = <EmptyState icon={<DocumentIcon size={28} />} title="אין עדיין מה להציג בדוחות" body="אחרי שנרשמות הכנסות והוצאות, הרווח והמאזן מופיעים כאן." action={<Button onClick={() => { pick.setOpen(true); }}>בחירת תקופה אחרת</Button>} />;
  } else {
    const pnl = statement?.currencies[0];
    const sheet = balance?.currencies[0];
    const pnlCard = statement != null ? (
      <ReportCard
        to={pnlTo("category")}
        title="רווח והפסד"
        label="רווח"
        figure={pnl == null ? "—" : <Amount agorot={pnl.net_minor} currency={pnl.currency} loss={pnl.net_minor < 0n} size="card" />}
        sub={pnl == null ? null : <Sub first={["הכנסות", <Amount key="income" agorot={pnl.income_minor} currency={pnl.currency} income />]} second={["הוצאות", <Amount key="expense" agorot={pnl.expense_minor} currency={pnl.currency} />]} />}
      />
    ) : statementFailed ? <ReportCardFailed title="רווח והפסד" offline={offline} onRetry={() => { statementRead.refetch(); }} /> : <ReportCardSkeleton />;
    const balanceCard = balance != null ? (
      <ReportCard
        to={balanceTo("assets")}
        title="מאזן"
        label="הון עצמי"
        figure={sheet == null ? "—" : <Amount agorot={equityTotal(sheet)} currency={sheet.currency} loss={equityTotal(sheet) < 0n} size="card" />}
        sub={sheet == null ? null : <Sub first={["נכסים", <Amount key="assets" agorot={sheet.total_assets_minor} currency={sheet.currency} />]} second={["התחייבויות", <Amount key="liabilities" agorot={sheet.liabilities.total_minor} currency={sheet.currency} />]} />}
      />
    ) : balanceFailed ? <ReportCardFailed title="מאזן" offline={offline} onRetry={() => { balanceRead.refetch(); }} /> : <ReportCardSkeleton />;
    const memberCard = member != null ? <MemberCard read={member} to={`/reports/member${search}`} />
      : memberFailed ? <ReportCardFailed title="דוח שותף" offline={offline} onRetry={() => { void memberQuery.refetch(); }} />
      : live ? <ReportCardSkeleton /> : null;
    body = (
      <>
        {pnlCard}
        {balanceCard}
        {memberCard}
        <section className="ui-rep-hub-cuts" aria-labelledby="rep-hub-cuts">
          <h2 id="rep-hub-cuts" className="t-section ui-rep-hub-cuts-title">פירוקים</h2>
          <List>
            <ListRow variant="item" icon={<ProjectsIcon />} title="רווח והפסד לפי פרויקט" hint="ההוצאות הכלליות בנפרד" href={pnlTo("project")} chevron />
            <ListRow variant="item" icon={<CalendarIcon />} title="רווח והפסד לפי חודש" href={pnlTo("month")} chevron />
            <ListRow variant="item" icon={<BuildingIcon />} title="מאזן לפי פרויקט" hint="שווי פחות הלוואה" href={balanceTo("project")} chevron />
          </List>
          {byProjectFailed && byProject == null ? <FailureLine offline={offline} onRetry={() => { byProjectRead.refetch(); }} /> : null}
        </section>
        {statement == null && balance == null ? null : <Button variant="secondary" full onClick={() => { setShareOpen(true); }}>שליחת רווח והפסד ומאזן לרו״ח</Button>}
      </>
    );
  }

  return (
    <div className="ui-rep-hub">
      {header}
      <div className="ui-rep-hub-body">
        {offlineSince == null ? null : <BandOfflineLine since={offlineSince} onPage />}
        {body}
      </div>
      <PnlPeriodSheet open={pick.open} onOpenChange={pick.onOpenChange} value={period} today={today} onPick={pick.pick} />
      <ReportShareSheet open={shareOpen} onOpenChange={setShareOpen} state={shareStateOf("pnl", period, { kind: "today" }, null, false)} today={today} projects={byProject?.projects ?? []} />
    </div>
  );
}

/** `/reports`: the hub, or an old link (`?kind=balance`, the project band's `?scope=project&project=`) sent on with its state. */
export function ReportsScreen() {
  const location = useLocation();
  const target = legacyReportsTarget(new URLSearchParams(location.search));
  if (target != null) return <Navigate to={target} replace />;
  return <ReportsHubScreen />;
}
