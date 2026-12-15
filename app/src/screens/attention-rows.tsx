import { formatAmountText } from "@flow/shared";
import type { AmountChangeView } from "../amount-changes";
import { missingBillsTitle, type ChargeChangeView, type LateTarget } from "../forecast";
import { chargeHref } from "../recurring-charge";
import { countTag } from "../ui/attention-cards";
import type { BannerRow } from "../ui/banner";
import type { UtilityRefundCount } from "../utility-refund-count";
import { reviewItems, reviewMinutes } from "../weekly-summary";
import { BankIcon, CalendarIcon, InvoiceIcon, TrendDownIcon, TrendUpIcon } from "../ui/icons";

// Home's attention rows, in their own file so the project page (FLOW-435) shows them without
// loading Home. HomeScreen.tsx re-exports attentionRows for its older importers.

/**
 * FLOW-321. The Home pending card: one row to Review and one to Unpaid with its
 * total, each only when it has something. A count of 1 reads singular. FLOW-403 adds a
 * third row, the late recurring bills, as a count only. FLOW-415 (b-2): late income gets its own
 * count row, and a recurring payment 20% or more off its usual amount gets a row with an up or down
 * arrow that opens it; two or more share one row, "N חיובים קבועים השתנו", that opens the list of
 * those charges (FLOW-1021). FLOW-1419: no row can be hidden; each leaves once what it counts is handled (decision
 * 0279). The late count rows open the קבועים screen at their section. FLOW-941: the transfers between two Mercury connections Flow suggests get a
 * count row under the review row, opening העברות לבדיקה. FLOW-1135: the utility bills the tenant did not pay back get
 * a row after it (V3-Home-UtilityRefunds), opening החזרי חשבונות.
 */
export function attentionRows({
  pending,
  transfers = 0,
  utilities,
  unpaidCount,
  unpaidGross,
  currency = "ILS",
  unpaidOther = [],
  missingCount = 0,
  missingIncome = 0,
  missingName,
  missingIncomeName,
  missingTarget,
  missingIncomeTarget,
  missingTo = "/missing-bills",
  changes = [],
  amountChanges = [],
  search,
}: {
  pending: number;
  /** FLOW-941: suggested transfers between two Mercury connections. */
  transfers?: number;
  /** FLOW-1135: the utility bills not refunded (count_utility_refunds). */
  utilities?: UtilityRefundCount;
  unpaidCount: number;
  unpaidGross: bigint;
  /** The company's base currency for the open invoices' total (ILS when not given). */
  currency?: string;
  unpaidOther?: { currency: string; minor: bigint }[];
  /** Late bills (expenses). */
  missingCount?: number;
  /** FLOW-415 (b-2): late income, on its own row. */
  missingIncome?: number;
  /** FLOW-1246: the party's name of the one late bill (lateItemName); used only when missingCount is 1. */
  missingName?: string;
  /** FLOW-1246: the party's name of the one late income (lateItemName); used only when missingIncome is 1. */
  missingIncomeName?: string;
  /** FLOW-1247: the one late bill's party and project; its named row opens that charge's page. */
  missingTarget?: LateTarget;
  /** FLOW-1247: the one late income's party and project. */
  missingIncomeTarget?: LateTarget;
  /** The קבועים screen; each row opens it at its section. */
  missingTo?: string;
  changes?: readonly ChargeChangeView[];
  /** FLOW-1437: this month's amount changes the 20% rows above leave out (beyondBigChanges). */
  amountChanges?: readonly AmountChangeView[];
  search: string;
}): BannerRow[] {
  const rows: BannerRow[] = [];
  if (pending > 0) {
    rows.push({
      id: "review",
      to: `/review${search}`,
      title: pending === 1 ? "פריט אחד ממתין לאישור" : <><bdi dir="ltr">{String(pending)}</bdi> פריטים ממתינים לאישור</>,
      short: "לאישור",
      tag: countTag(pending, "פריט אחד", "פריטים"),
      // FLOW-958, FLOW-961: Home and the project page draw this row as their one filled button
      // (ReviewButton), worded as the weekly sheet's; the time is drawn smaller so the label holds one line at 320.
      button: { label: reviewItems(pending), hint: reviewMinutes(pending) },
    });
  }
  if (transfers > 0) {
    rows.push({
      id: "transfers",
      to: `/transfers${search}`,
      // The bank icon Home already loads (between two bank accounts), not one more icon in its first load.
      icon: <BankIcon size={24} stroke={1.9} />,
      title: transfers === 1 ? "העברה אחת לבדיקה" : <><bdi dir="ltr">{String(transfers)}</bdi> העברות לבדיקה</>,
      short: "לבדיקה",
      tag: countTag(transfers, "העברה אחת", "העברות"),
      hint: "בין חשבונות Mercury",
    });
  }
  const utilityRow = utilities == null ? null : utilityRefundsRow(utilities, `/utility-refunds${search}`);
  if (utilityRow != null) rows.push(utilityRow);
  if (unpaidCount > 0) {
    rows.push({
      id: "unpaid",
      to: `/unpaid${search}`,
      icon: <InvoiceIcon />,
      // The board's title carries the total: "3 חשבוניות פתוחות · $21,300" (V3-Home); the card draws only the title.
      title: unpaidOther.length === 0 && unpaidGross !== 0n ? (
        <>{unpaidCount === 1 ? "חשבונית פתוחה אחת" : <><bdi dir="ltr">{String(unpaidCount)}</bdi> חשבוניות פתוחות</>} · <bdi dir="ltr">{formatAmountText(unpaidGross, currency)}</bdi></>
      ) : unpaidCount === 1 ? "חשבונית פתוחה אחת" : <><bdi dir="ltr">{String(unpaidCount)}</bdi> חשבוניות פתוחות</>,
      // FLOW-1097: under 360px "לגבייה" and the one total ("חשבוניות פתוחות" and a total do not fit at 320); with no
      // one total, the invoices' count.
      short: "לגבייה",
      tag: unpaidOther.length === 0 && unpaidGross !== 0n ? formatAmountText(unpaidGross, currency) : countTag(unpaidCount, "חשבונית אחת", "חשבוניות"),
      // The title carries the one total (above), so a list that draws the hint (the project page's rows) does not repeat it.
      hint: unpaidOther.length === 0 ? (
        unpaidGross !== 0n ? "לגבייה" : <><bdi dir="ltr">{formatAmountText(unpaidGross, currency)}</bdi> · לגבייה</>
      ) : (
        <>
          {[
            ...(unpaidGross !== 0n ? [formatAmountText(unpaidGross, currency)] : []),
            ...unpaidOther.map((total) => formatAmountText(total.minor, total.currency)),
          ].map((text) => (
            <span key={text}><bdi dir="ltr">{text}</bdi> · </span>
          ))}
          לגבייה
        </>
      ),
    });
  }
  // FLOW-403 (plan option A1): a count, no hint and no total, only when a bill is late. FLOW-415
  // (b-2): late income has its own row; both open the קבועים screen at לא הגיעו. FLOW-1246: one late
  // item names its party ("החשבון של X לא הגיע"); two or more keep the count.
  const named = (n: number, name: string | undefined): name is string => n === 1 && name != null;
  // FLOW-1247: a named row opens its own charge's page; two or more, or no party, keep the list at its late section.
  const lateTo = (n: number, name: string | undefined, target: LateTarget | undefined, income: boolean) =>
    named(n, name) && target != null ? chargeHref(income ? "income" : "expense", target.partyId, search, target.projectId) : `${missingTo}${search}#late`;
  const count = (n: number, income: boolean, name: string | undefined) => {
    if (named(n, name)) {
      return income ? <>התנועה הקבועה של <bdi className="ui-attn-name">{name}</bdi> לא הגיעה</> : <>החשבון של <bdi className="ui-attn-name">{name}</bdi> לא הגיע</>;
    }
    return n === 1 ? missingBillsTitle(1, income) : <><bdi dir="ltr">{String(n)}</bdi> {income ? "תנועות קבועות לא הגיעו" : "חשבונות לא הגיעו"}</>;
  };
  if (missingCount > 0) {
    rows.push({ id: "missing", to: lateTo(missingCount, missingName, missingTarget, false), icon: <CalendarIcon size={24} stroke={1.9} />, title: count(missingCount, false, missingName), wrapTitle: named(missingCount, missingName), short: "לא הגיעו", tag: countTag(missingCount, "חשבון אחד", "חשבונות") });
  }
  if (missingIncome > 0) {
    rows.push({ id: "missing-income", to: lateTo(missingIncome, missingIncomeName, missingIncomeTarget, true), icon: <CalendarIcon size={24} stroke={1.9} />, title: count(missingIncome, true, missingIncomeName), wrapTitle: named(missingIncome, missingIncomeName), short: "לא הגיעו", tag: countTag(missingIncome, "הכנסה אחת", "הכנסות") });
  }
  // FLOW-415: one changed charge opens its payment. FLOW-1021: two or more share a row that opens
  // חיובים שהשתנו, the list of just those charges, each with its amount and its usual one.
  const [only] = changes;
  if (changes.length === 1 && only != null) {
    rows.push(changeRow(only));
  } else if (changes.length > 1) {
    rows.push({
      id: "changes",
      to: `/recurring/changes${search}`,
      // All drops draw the down arrow; any rise draws the up one.
      icon: changes.every((change) => change.down) ? <TrendDownIcon size={24} stroke={1.9} /> : <TrendUpIcon size={24} stroke={1.9} />,
      title: <><bdi dir="ltr">{String(changes.length)}</bdi> חיובים קבועים השתנו</>,
      short: "חיובים קבועים השתנו",
      tag: String(changes.length),
    });
  }
  // FLOW-1437: a recurring payment off its usual amount by more than 1% (less than the 20% above) opens סכומים
  // שהשתנו, where the owner updates the usual amount or leaves it; one names its payee, two or more are counted.
  const [oneAmount] = amountChanges;
  if (amountChanges.length === 1 && oneAmount != null) {
    rows.push({
      id: "amount-changes",
      to: `/recurring/amounts${search}`,
      icon: oneAmount.up ? <TrendUpIcon size={24} stroke={1.9} /> : <TrendDownIcon size={24} stroke={1.9} />,
      title: <>הסכום של <bdi className="ui-attn-name">{oneAmount.title}</bdi> השתנה</>,
      wrapTitle: true,
      short: "סכום קבוע השתנה",
      tag: oneAmount.now,
      hint: <><bdi dir="ltr">{oneAmount.now}</bdi> במקום <bdi dir="ltr">{oneAmount.usual}</bdi> · לעדכן?</>,
    });
  } else if (amountChanges.length > 1) {
    rows.push({
      id: "amount-changes",
      to: `/recurring/amounts${search}`,
      icon: amountChanges.every((change) => !change.up) ? <TrendDownIcon size={24} stroke={1.9} /> : <TrendUpIcon size={24} stroke={1.9} />,
      title: <><bdi dir="ltr">{String(amountChanges.length)}</bdi> סכומים קבועים השתנו</>,
      short: "סכומים קבועים השתנו",
      tag: String(amountChanges.length),
    });
  }
  return rows;
}

/**
 * One changed recurring charge: its arrow, "חשמל עלה", and "₪2,550 במקום ₪1,850"; it opens the payment.
 * Home says "· חיוב קבוע" after it; the changed-charges list (FLOW-1021) is all recurring, so it leaves that out.
 */
export function changeRow(change: ChargeChangeView, { saysRecurring = true }: { saysRecurring?: boolean } = {}): BannerRow {
  return {
    id: `change:${change.id}`,
    to: change.href,
    icon: change.down ? <TrendDownIcon size={24} stroke={1.9} /> : <TrendUpIcon size={24} stroke={1.9} />,
    title: change.title,
    // FLOW-1097: under 360px "חשמל עלה" and its new amount; the usual one is on the payment.
    short: change.title,
    tag: change.now,
    // One line, cut at its end only when it does not fit (43-home.css).
    hint: <><bdi dir="ltr">{change.now}</bdi> במקום <bdi dir="ltr">{change.usual}</bdi>{saysRecurring ? " · חיוב קבוע" : null}</>,
  };
}

/**
 * FLOW-1135 (V3-Home-UtilityRefunds, V3-Project-Rent-Utilities): "N חשבונות לא הוחזרו · $X", only when there is one.
 * One currency shows its total; several show the count alone. Home and the property page share it. FLOW-1143: Flow
 * suggests no refund, so there is no "לבדיקה" variant.
 */
export function utilityRefundsRow({ notRefunded, totals }: UtilityRefundCount, to: string): BannerRow | null {
  if (notRefunded === 0) return null;
  const [only] = totals.length === 1 ? totals : [];
  const total = only == null ? null : formatAmountText(only.minor, only.currency, { detail: true });
  const count = notRefunded === 1 ? "חשבון אחד לא הוחזר" : <><bdi dir="ltr">{String(notRefunded)}</bdi> חשבונות לא הוחזרו</>;
  return {
    id: "utility-refunds",
    to,
    icon: <InvoiceIcon />,
    title: total == null ? count : <>{count} · <bdi dir="ltr">{total}</bdi></>,
    // FLOW-1097: under 360px the short title and the total (or the count) on one line.
    short: "לא הוחזרו",
    tag: total ?? countTag(notRefunded, "חשבון אחד", "חשבונות"),
  };
}
