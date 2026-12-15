import { formatAmountText, type CashCurrencyRow, type CashLine, type CashMonth, type CashSide } from "@flow/shared";
import { cashAmountsText, type CashRow } from "./ui/cash-rows";
import { HEBREW_MONTHS, israelToday } from "./ui/date-math";
import { homeMonthPath } from "./home-month";
import { LOAN_PART_LABEL, LOAN_PART_ORDER, type LoanPartKey } from "./ui/loan-part-terms";
import type { SplitHintPart } from "./ui/split-parts-hint";

/**
 * FLOW-413 (owner's "Cash first", frame b; decision 0168). The words, paths and figures of the
 * monthly cash view: Home shows this month's תזרים, then נכנס and יצא, then רווח החודש and the
 * earlier months.
 */

/** Home reads this many months: the current one and the earlier ones under "חודשים קודמים". */
export const CASH_MONTHS = 4;

/** yyyy-mm of a `cash_months` month ("2026-10-01"). */
export function cashMonthKey(month: string): string {
  return month.slice(0, 7);
}

export function isCashMonthKey(value: string | undefined): value is string {
  return value != null && /^\d{4}-(0[1-9]|1[0-2])$/.test(value);
}

/** The month's name; a month outside the current year keeps its year ("דצמבר 2025"). */
export function cashMonthName(key: string, now = new Date()): string {
  const name = HEBREW_MONTHS[Number(key.slice(5, 7)) - 1] ?? key;
  return key.slice(0, 4) === israelToday(now).slice(0, 4) ? name : `${name} ${key.slice(0, 4)}`;
}

/** "תזרים אוקטובר": the band's label, and a month page's title. */
export function cashTitle(key: string, now = new Date()): string {
  return `תזרים ${cashMonthName(key, now)}`;
}

/** A month's lines page: נכנס, יצא, or (FLOW-418) "kept", the cash the P&L leaves out. */
export type CashListSide = CashSide | "kept";

export function cashSideLabel(side: CashListSide): string {
  if (side === "kept") return NOT_IN_PROFIT_LABEL;
  return side === "in" ? "נכנס" : "יצא";
}

export function isCashSide(value: string | undefined): value is CashListSide {
  return value === "in" || value === "out" || value === "kept";
}

/** FLOW-418 (glossary: kept-out is "לא נספר ברווח"). */
export const NOT_IN_PROFIT_LABEL = "לא נספר ברווח";

/** The cash profit leaves out: with רווח החודש it adds up to the month's figure. */
export function notInProfitMinor(row: CashCurrencyRow): bigint {
  return row.net_minor - row.profit_minor;
}

/** The row's hint: the two largest categories profit leaves out ("שיפוץ והשבחה, השקעת בעלים"). */
export function notInProfitHint(row: CashCurrencyRow | undefined): string | undefined {
  const names = (row?.not_in_profit_categories ?? []).map((category) => category.name).filter((name) => name !== "");
  if (names.length === 0) return undefined;
  const shown = names.slice(0, 2).join(", ");
  return names.length > 2 ? `${shown} ועוד` : shown;
}

/**
 * What the categories don't cover (VAT, a line out of the view but in profit): the lines page
 * says so under its figure, so its rows and figure still add up.
 */
export function notInProfitRest(row: CashCurrencyRow): bigint {
  return notInProfitMinor(row) - row.not_in_profit_categories.reduce((sum, category) => sum + category.amount_minor, 0n);
}

/** The lines behind one month's נכנס, יצא or לא נספר ברווח in one currency. */
export function cashLinesPath(key: string, side: CashListSide, currency: string, search: string): string {
  return `/cash/${key}/${side}/${currency}${search}`;
}

/** The base currency first, then the others as the server sends them. */
export function cashRows(month: CashMonth | undefined, base: string): CashCurrencyRow[] {
  const rows = month?.by_currency ?? [];
  if (rows.some((row) => row.currency === base)) return rows;
  return [
    {
      currency: base,
      in_minor: 0n,
      out_minor: 0n,
      net_minor: 0n,
      profit_minor: 0n,
      excluded_count: 0,
      excluded_in_minor: 0n,
      excluded_out_minor: 0n,
      not_in_profit_categories: [],
    },
    ...rows,
  ];
}

/** A currency other than the base shows only in a month where it moved. */
export function shownCashRows(month: CashMonth | undefined, base: string): CashCurrencyRow[] {
  return cashRows(month, base).filter(
    (row) => row.currency === base || row.in_minor !== 0n || row.out_minor !== 0n || row.profit_minor !== 0n,
  );
}

/** The profit view (frame b-2). "רווח החודש" opens it on its month: `?month=` for an earlier month, as Home does. */
export function profitPath(key: string, search: string, now = new Date()): string {
  return `/profit${homeMonthPath(key, search, israelToday(now).slice(0, 7)).slice(1)}`;
}

/**
 * The rows under a month's cash figure: נכנס and יצא open the month's lines, רווח החודש (on an
 * earlier month "רווח ב<month>") opens the profit view for the month, and (FLOW-418) לא נספר ברווח, the rest of the month's figure, opens
 * the lines profit leaves out; it shows only when some currency has any. Each row lists the base
 * currency, then any other that moved.
 */
export function cashSummaryRows(key: string, rows: CashCurrencyRow[], search: string, now = new Date()): CashRow[] {
  const name = cashMonthName(key, now);
  const base = rows[0]?.currency ?? "ILS";
  const amounts = (pick: (row: CashCurrencyRow) => bigint) => rows.map((row) => ({ currency: row.currency, minor: pick(row) }));
  const incoming = amounts((row) => row.in_minor);
  const outgoing = amounts((row) => row.out_minor);
  const profit = amounts((row) => row.profit_minor);
  const kept = amounts(notInProfitMinor);
  const keptRow: CashRow[] = kept.some((amount) => amount.minor !== 0n)
    ? [
        {
          id: "kept",
          label: NOT_IN_PROFIT_LABEL,
          hint: notInProfitHint(rows[0]),
          tone: "aside",
          amounts: kept,
          href: cashLinesPath(key, "kept", base, search),
          name: `${[NOT_IN_PROFIT_LABEL, notInProfitHint(rows[0])].filter(Boolean).join(", ")}, ${cashAmountsText(kept)} ב${name} – פירוט`,
        },
      ]
    : [];
  return [
    {
      id: "in",
      label: cashSideLabel("in"),
      tone: "in",
      amounts: incoming,
      href: cashLinesPath(key, "in", base, search),
      name: `נכנס ${cashAmountsText(incoming)} ב${name} – פירוט`,
    },
    {
      id: "out",
      label: cashSideLabel("out"),
      tone: "out",
      amounts: outgoing,
      href: cashLinesPath(key, "out", base, search),
      name: `יצא ${cashAmountsText(outgoing)} ב${name} – פירוט`,
    },
    {
      id: "profit",
      // FLOW-362: an earlier month's row names its month; the current month keeps "רווח החודש".
      label: key === israelToday(now).slice(0, 7) ? "רווח החודש" : `רווח ב${name}`,
      tone: "quiet",
      amounts: profit,
      href: profitPath(key, search, now),
      name: `רווח ב${name} ${cashAmountsText(profit)}`,
    },
    ...keptRow,
  ];
}

/** The quiet line under a year: the current year's month count, or the first year's first month. */
/** FLOW-442: a cash line's loan part, when the row is one part of a loan payment. */
export function cashLoanPart(part: string | null | undefined): LoanPartKey | null {
  return part != null && (LOAN_PART_ORDER as readonly string[]).includes(part) ? (part as LoanPartKey) : null;
}

/**
 * FLOW-432. A split line's parts as its row hint names them: each part this row counts, by its
 * category, with its amount (cents when it has them), and the whole line. null for any other row.
 */
export function cashLineSplit(row: Pick<CashLine, "parts" | "line_minor" | "currency"> & Partial<Pick<CashLine, "part" | "amount_minor">>): { parts: SplitHintPart[]; total: string } | null {
  // FLOW-442: a loan payment's part is a row of its own; it names its part ("קרן"), out of the whole payment.
  const loanPart = cashLoanPart(row.part);
  if (loanPart != null && row.line_minor != null && row.amount_minor != null) {
    return {
      parts: [{ name: LOAN_PART_LABEL[loanPart], amount: formatAmountText(row.amount_minor < 0n ? -row.amount_minor : row.amount_minor, row.currency, { detail: true }) }],
      total: formatAmountText(row.line_minor, row.currency, { detail: true }),
    };
  }
  if (row.parts == null || row.parts.length === 0 || row.line_minor == null) return null;
  return {
    parts: row.parts.map((part) => ({
      name: part.name ?? "חלק",
      amount: formatAmountText(part.amount_minor < 0n ? -part.amount_minor : part.amount_minor, row.currency, { detail: true }),
    })),
    total: formatAmountText(row.line_minor, row.currency, { detail: true }),
  };
}

/**
 * FLOW-366: the transaction page's Back label when the list it was opened from is a month's lines
 * ("יצא" or "נכנס"); null for any other list, so the page keeps its own parent.
 */
export function cashLinesBackLabel(from: string): string | null {
  const path = from.split("?")[0] ?? "";
  const match = /^\/cash\/\d{4}-\d{2}\/(in|out)\/[A-Z]{3}$/u.exec(path);
  return match?.[1] == null ? null : cashSideLabel(match[1] === "in" ? "in" : "out");
}
