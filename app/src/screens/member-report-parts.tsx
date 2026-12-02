import { formatMoney, type MemberShareResult, type PropertyShare } from "@flow/shared";
import type { ReactNode } from "react";
import { Amount } from "../ui/amount";
import { Button } from "../ui/button";
import { formatDisplay } from "../ui/date-math";
import { List, ListRow } from "../ui/list-row";
import { Sheet } from "../ui/sheet";
import { israelSyncPhrase } from "../sync-phrase";
import { ALL_IN_HINT, bpText, noAllInText, type DrillKey, type ReportMode } from "./member-report-format";
import { investmentBase } from "./project-returns-parts";

/* ------------------------------------------------------------------------------------------------
 * FLOW-1121: one row of החישוב, opened. Its figure per property (or per member, for the share) and the total,
 * every number from computeMemberShare's result. The selling cost's sheet lets the owner change the percents.
 * ---------------------------------------------------------------------------------------------- */

/**
 * FLOW-1121: when the Treasury's yields were last fetched ("עודכן ב-14:05", "עוד לא עודכן"), and for the owner,
 * רענון, which asks for them now. On the rate card and at the top of the yields sheet.
 */
export function TreasuryUpdated({ fetchedAt, onRefresh, busy }: { fetchedAt: string | null | undefined; onRefresh?: () => void; busy: boolean }) {
  return (
    <p className="ui-msr-yield-source ui-msr-updated">
      <span>{israelSyncPhrase(fetchedAt) ?? "עוד לא עודכן"}</span>
      {onRefresh == null ? null : (
        <>
          <span aria-hidden="true">·</span>
          <Button variant="link" disabled={busy} onClick={onRefresh} aria-label="רענון תשואות האג״ח">רענון</Button>
        </>
      )}
    </p>
  );
}

type Line = { key: string; title: string; hint: string; minor: bigint; property?: PropertyShare; muted?: boolean };

/**
 * FLOW-1129: a refinance row's properties that are not refinanced sit apart, under `rest`, with their own sum, so the
 * total plainly adds up the lines above it.
 */
type Drill = { title: string; help: string; lines: Line[]; total: bigint; totalLabel: string; rest?: { title: string; lines: Line[]; total: bigint } };

const NOT_REFINANCED = "לא ממוחזרים · לא נספרים";

/** The refinanced properties' lines, and the others apart. */
function byRefinance(drill: Drill): Drill {
  const counted = drill.lines.filter((l) => l.property?.refinances !== false);
  const rest = drill.lines.filter((l) => l.property?.refinances === false).map((l) => ({ ...l, muted: true }));
  if (rest.length === 0) return drill;
  return { ...drill, lines: counted, rest: { title: NOT_REFINANCED, lines: rest, total: rest.reduce((sum, l) => sum + l.minor, 0n) } };
}

/** What one row of החישוב is made of. Exported for its tests. */
export function drillOf(key: DrillKey, mode: ReportMode, r: MemberShareResult, currency: string): Drill {
  const money = (minor: bigint) => formatMoney(minor, currency);
  const t = r.totals;
  const props = r.properties;
  const each = (title: string, help: string, total: bigint, line: (p: PropertyShare) => Omit<Line, "key" | "title" | "property">,
    only: readonly PropertyShare[] = props): Drill => ({
    title, help, total, totalLabel: "סה״כ",
    lines: only.map((p) => ({ key: p.projectId, title: p.name, property: p, ...line(p) })),
  });
  // FLOW-1124: the profit counts the properties with an all-in.
  const withAllIn = props.filter((p) => p.allInMinor != null);
  const propertyName = (id: string | null) => (id == null ? "של החברה" : props.find((p) => p.projectId === id)?.name ?? "");
  const offProperty = r.memberLoans.filter((l) => l.projectId == null);
  // FLOW-1129: on ריפייננס, the members' loans are the ones a refinance pays off.
  const refiMode = mode === "refi";
  const memberLoanLines = (refiMode ? r.memberLoans.filter((l) => l.projectId != null && props.some((p) => p.projectId === l.projectId && p.refinances)) : r.memberLoans)
    .map((l) => ({ key: l.loanId, title: l.name, hint: `${l.member} · ${propertyName(l.projectId)}`, minor: l.balanceMinor }));
  switch (key) {
    case "value":
      return each("שווי הנכסים", "השווי מההערכה האחרונה של כל נכס, כפי שנרשם בעמוד הנכס.", t.valueMinor,
        (p) => ({ hint: p.valueDate == null ? "בלי תאריך הערכה" : `הערכה מ־${formatDisplay(p.valueDate)}`, minor: p.valueMinor }));
    case "selling":
      return each("עלויות מכירה", "תיווך, עלויות סגירה ומסים במכירה: האחוז של כל נכס כפול השווי שלו. בלי אחוז משלו, 8%.", t.sellingCostMinor,
        (p) => ({ hint: `${bpText(p.sellingCostBp)}${p.sellingCostDefault ? " (ברירת מחדל)" : ""} × ${money(p.valueMinor)}`, minor: p.sellingCostMinor }));
    case "loans":
      return each("סילוק הלוואות", "היתרה היום של ההלוואות הפתוחות של כל נכס, בלי הלוואות השותפים.", t.bankLoanMinor,
        (p) => ({
          hint: p.bankLoanMinor === 0n ? "אין הלוואה פתוחה" : p.memberLoanMinor === 0n ? "יתרות היום" : `יתרות היום · בלי הלוואת שותף ${money(p.memberLoanMinor)}`,
          minor: p.bankLoanMinor,
        }));
    case "member_loans":
      return {
        title: "הלוואות שותפים",
        help: refiMode
          ? "הלוואה ששותף נתן לחברה על נכס שממוחזר: ההלוואה החדשה מסלקת אותה, והכסף חוזר לאותו שותף."
          : "הלוואות ששותף נתן לחברה. במכירה הן מוחזרות לפני חלוקת ההון, ונספרות בסכום של אותו שותף.",
        total: refiMode ? t.payoffMemberLoansMinor : t.memberLoansMinor,
        totalLabel: "סה״כ",
        lines: memberLoanLines,
      };
    case "net": {
      // A member's loan to the company, on no property, is repaid from the whole (FLOW-1124).
      const drill = each("הון נקי", "מה שנשאר לשותפים: שווי כל נכס, פחות עלויות המכירה, פחות ההלוואות; ופחות הלוואות השותפים לחברה.", t.equityMinor,
        (p) => ({ hint: `${money(p.valueMinor)} − ${money(p.sellingCostMinor)} − ${money(p.loanBalanceMinor)}`, minor: p.saleNetMinor }));
      return {
        ...drill,
        lines: [...drill.lines, ...offProperty.map((l) => ({ key: l.loanId, title: l.name, hint: `הלוואת שותף · ${l.member}`, minor: -l.balanceMinor }))],
      };
    }
    case "profit_value":
      return each("שווי הנכסים", "השווי של כל נכס שיש לו עלות כוללת.", t.profitValueMinor,
        (p) => ({ hint: p.valueDate == null ? "בלי תאריך הערכה" : `הערכה מ־${formatDisplay(p.valueDate)}`, minor: p.valueMinor }), withAllIn);
    case "profit_selling":
      return each("עלויות מכירה", "האחוז של כל נכס כפול השווי שלו. בלי אחוז משלו, 8%.", t.profitSellingMinor,
        (p) => ({ hint: `${bpText(p.sellingCostBp)} × ${money(p.valueMinor)}`, minor: p.sellingCostMinor }), withAllIn);
    case "all_in":
      return each("עלות כוללת", `${ALL_IN_HINT}, כמו בעמוד ההשקעה של כל נכס. נכס בלי מחיר קנייה, או בלי עלות שיפוץ במטבע שלו, לא נספר.`, t.allInMinor,
        (p) => (p.allInMinor == null
          ? { hint: `${noAllInText(p)} · לא נספר`, minor: 0n, muted: true }
          : { hint: `${money(p.purchaseMinor ?? 0n)} + ${money(p.rehabMinor ?? 0n)} + ${money(p.holdingMinor ?? 0n)}`, minor: p.allInMinor }));
    case "profit":
      return each("רווח", "שווי, פחות עלויות המכירה, פחות העלות הכוללת. כמו הרווח הנקי בעמוד ההשקעה.", t.profitMinor,
        (p) => (p.profitMinor == null || p.allInMinor == null
          ? { hint: `${noAllInText(p)} · לא נספר`, minor: 0n, muted: true }
          : { hint: `${money(p.valueMinor)} − ${money(p.sellingCostMinor)} − ${money(p.allInMinor)}`, minor: p.profitMinor }));
    case "profit_share":
      return {
        title: "הרווח של כל שותף",
        help: "אחוז הבעלות של כל שותף כפול הרווח.",
        total: t.profitMinor,
        totalLabel: "לכל השותפים",
        lines: r.members.map((m) => ({ key: m.name, title: m.name, hint: `${bpText(m.ownershipBp)} × ${money(t.profitMinor)}`, minor: m.profitMinor })),
      };
    case "total":
      return refiMode ? {
        title: "סה״כ לכל שותף",
        help: "החלק של כל שותף בכסף שמשתחרר, ועוד ההלוואות שנתן לחברה על הנכסים הממוחזרים, שמוחזרות לו בריפייננס.",
        total: r.members.reduce((sum, m) => sum + m.refiTotalMinor, 0n),
        totalLabel: "לכל השותפים",
        lines: r.members.map((m) => ({ key: m.name, title: m.name, hint: `${money(m.refinanceMinor)} + ${money(m.refiLoansMinor)}`, minor: m.refiTotalMinor })),
      } : {
        title: "סה״כ לכל שותף",
        help: "החלק של כל שותף בהון הנקי, ועוד ההלוואות שנתן לחברה, שמוחזרות במכירה.",
        total: r.members.reduce((sum, m) => sum + m.saleTotalMinor, 0n),
        totalLabel: "לכל השותפים",
        lines: r.members.map((m) => ({ key: m.name, title: m.name, hint: `${money(m.saleMinor)} + ${money(m.loansMinor)}`, minor: m.saleTotalMinor })),
      };
    case "loan":
      return byRefinance(each("הלוואה חדשה", `${bpText(r.assumptions.ltvBp)} מהשווי של כל נכס. נספרים רק נכסים שמשחררים כסף.`, t.newLoanMinor,
        (p) => ({ hint: `${bpText(r.assumptions.ltvBp)} × ${money(p.valueMinor)}`, minor: p.newLoanMinor })));
    case "payoff":
      // A member's loan on a refinanced property is its own row (החזר הלוואות שותפים); here, the rest.
      return byRefinance(each(t.payoffMemberLoansMinor === 0n ? "סילוק ההלוואות הקיימות" : "סילוק הלוואות",
        "ההלוואה החדשה מסלקת את ההלוואות הפתוחות של הנכס.", t.payoffMinor - t.payoffMemberLoansMinor,
        (p) => ({ hint: p.memberLoanMinor === 0n ? "יתרות היום" : `יתרות היום · בלי הלוואת שותף ${money(p.memberLoanMinor)}`, minor: p.bankLoanMinor })));
    case "closing":
      return byRefinance(each("עלויות סגירה", `${bpText(r.assumptions.closingBp)} מההלוואה החדשה של כל נכס.`, t.closingMinor,
        (p) => ({ hint: `${bpText(r.assumptions.closingBp)} × ${money(p.newLoanMinor)}`, minor: p.closingMinor })));
    case "cash":
      return byRefinance(each("כסף שמשתחרר", "הלוואה חדשה, פחות הסילוק, פחות עלויות הסגירה. נכס שלא משחרר כסף לא ממוחזר.", t.cashOutMinor,
        (p) => ({ hint: `${money(p.newLoanMinor)} − ${money(p.loanBalanceMinor)} − ${money(p.closingMinor)}`, minor: p.cashOutMinor })));
    case "share": {
      const whole = mode === "sell" ? t.equityMinor : t.cashOutMinor;
      return {
        title: "החלק של כל שותף",
        help: `אחוז הבעלות של כל שותף כפול ${mode === "sell" ? "ההון הנקי" : "הכסף שמשתחרר"} של החברה.`,
        total: whole,
        totalLabel: "לכל השותפים",
        lines: r.members.map((m) => ({
          key: m.name,
          title: m.name,
          hint: `${bpText(m.ownershipBp)} × ${money(whole)}`,
          minor: mode === "sell" ? m.saleMinor : m.refinanceMinor,
        })),
      };
    }
  }
}

export function DrillSheet({ drill, mode, onOpenChange, result, currency, search, onEditSelling }: {
  drill: DrillKey | null;
  mode: ReportMode;
  onOpenChange: (open: boolean) => void;
  result: MemberShareResult;
  currency: string;
  search: string;
  /** The owner's selling-cost editor: one property's id, or null for every property. Absent for a viewer. */
  onEditSelling?: (projectId: string | null) => void;
}) {
  const d = drill == null ? null : drillOf(drill, mode, result, currency);
  const editing = drill === "selling" ? onEditSelling : undefined;
  let rows: ReactNode = null;
  let restRows: ReactNode = null;
  const row = (line: Line) => {
    const p = line.property;
    const common = { title: line.title, hint: line.hint, agorot: line.minor, currency, loss: line.minor < 0n, muted: line.muted } as const;
    if (p != null && editing != null) {
      return <ListRow key={line.key} variant="project" {...common} onClick={() => { editing(p.projectId); }} />;
    }
    return <ListRow key={line.key} variant="project" {...common} href={p == null ? undefined : `${investmentBase(p.projectId)}${search}`} />;
  };
  if (d != null) {
    restRows = d.rest?.lines.map(row) ?? null;
    rows = d.lines.map(row);
  }
  return (
    <Sheet open={drill != null} onOpenChange={onOpenChange} title={d?.title ?? ""} panelClassName="ui-sheet-wide ui-msr-sheet">
      {d == null ? null : (
        <>
          <p className="ui-msr-help">{d.help}</p>
          <List>{rows}</List>
          <p className="ui-msr-drill-total">
            <span>{d.totalLabel}</span>
            <Amount agorot={d.total} currency={currency} loss={d.total < 0n} />
          </p>
          {d.rest == null ? null : (
            <section className="ui-msr-drill-rest" aria-labelledby="msr-drill-rest">
              <h3 id="msr-drill-rest" className="t-section">{d.rest.title}</h3>
              <List>{restRows}</List>
              <p className="ui-msr-drill-total ui-msr-drill-rest-total">
                <span>סה״כ, לא נספר</span>
                <Amount agorot={d.rest.total} currency={currency} loss={d.rest.total < 0n} />
              </p>
            </section>
          )}
          {editing == null ? null : <Button variant="secondary" full onClick={() => { editing(null); }}>שינוי האחוז לכל הנכסים</Button>}
        </>
      )}
    </Sheet>
  );
}
