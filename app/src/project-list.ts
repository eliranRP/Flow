import { type CashLine, type ProjectCashRow, type ProjectsCashMonth, type SearchRow } from "@flow/shared";
import type { ScheduleRow } from "./recurring-schedule";

/**
 * FLOW-445: the Projects tab's list, as pure functions. The rows come from `projects_cash_month`;
 * the screen only lays them out.
 */

type Cash = ProjectCashRow["cash"];

/** A project's net for the month in one currency (minor units); zero when it has no line in it. */
export function netIn(cash: Cash, currency: string): number {
  return cash.find((row) => row.currency === currency)?.net_minor ?? 0;
}

/** "חדש" while the project has no line, invoice or month. A finished project shows "הסתיים" instead. */
export function projectStatusWord(row: Pick<ProjectCashRow, "status" | "first_month" | "is_overhead">): string | undefined {
  if (row.status === "finished") return "הסתיים";
  if (!row.is_overhead && row.first_month == null) return "חדש";
  return undefined;
}

/** True when spent is over the budget (the "מעל התקציב" hint). */
export function isOverBudget(row: Pick<ProjectCashRow, "budget_minor" | "spent_minor">): boolean {
  return row.budget_minor != null && row.spent_minor > row.budget_minor;
}

/**
 * Active projects in the list's order: the new ones first (newest first), then the biggest cash
 * movement this month (by its size), ties by name. The overhead project is not in this list.
 */
export function orderActiveProjects(rows: ProjectCashRow[], currency: string): ProjectCashRow[] {
  const active = rows.filter((row) => row.status === "active" && !row.is_overhead);
  const rank = (row: ProjectCashRow) => (projectStatusWord(row) === "חדש" ? 0 : 1);
  return [...active].sort((a, b) => {
    const byRank = rank(a) - rank(b);
    if (byRank !== 0) return byRank;
    if (rank(a) === 0) {
      const byCreated = b.created_at.localeCompare(a.created_at);
      if (byCreated !== 0) return byCreated;
    } else {
      const bySize = Math.abs(netIn(b.cash, currency)) - Math.abs(netIn(a.cash, currency));
      if (bySize !== 0) return bySize;
    }
    return a.name.localeCompare(b.name, "he");
  });
}

/** The unassigned line count in words for the list's link: one line, or N lines. */
export function unassignedCountLabel(count: number): string {
  return count === 1 ? "שורה אחת בלי פרויקט" : `${String(count)} שורות בלי פרויקט`;
}

/**
 * FLOW-1044 (BUILD-PLAN §5): what kind of project a row is. The new-project sheet stores its pick as the type
 * word, so a type that names a kind wins; otherwise the data decides: a budget or an ARV is a renovation, a rent
 * or a property value a rental, anything else a client project. The company's overhead project is overhead.
 */
export type ProjectKind = "renovation" | "rental" | "client" | "overhead";

/** The kinds in the list's order, with the word the sheet stores and the group head shows. */
export const PROJECT_KINDS: readonly { kind: ProjectKind; label: string }[] = [
  { kind: "renovation", label: "שיפוץ" },
  { kind: "rental", label: "השכרה" },
  { kind: "client", label: "פרויקט" },
  { kind: "overhead", label: "תקורה" },
];

const KIND_WORDS: readonly (readonly [ProjectKind, RegExp])[] = [
  ["overhead", /תקורה|overhead/iu],
  ["renovation", /שיפוץ|פליפ|flip|renovat|rehab/iu],
  ["rental", /השכרה|שכירות|rent/iu],
  ["client", /לקוח|פרויקט|client/iu],
];

/** The kind a type word names ("flip", "השכרה"), or null when it names none. */
export function kindFromType(type: string | null | undefined): ProjectKind | null {
  if (type == null || type.trim() === "") return null;
  return KIND_WORDS.find(([, words]) => words.test(type))?.[0] ?? null;
}

/** What the page or the row knows about a project, for its kind. */
export type KindSignals = {
  overhead: boolean;
  type: string | null;
  budget?: boolean;
  arv?: boolean;
  rent?: boolean;
  value?: boolean;
};

export function resolveProjectKind(signals: KindSignals): ProjectKind {
  if (signals.overhead) return "overhead";
  const named = kindFromType(signals.type);
  if (named != null) return named;
  if (signals.budget === true || signals.arv === true) return "renovation";
  if (signals.rent === true || signals.value === true) return "rental";
  return "client";
}

/** A row of the month's list: its kind from its type, its budget and the overhead flag. */
export function rowKind(row: Pick<ProjectCashRow, "is_overhead" | "type" | "budget_minor">): ProjectKind {
  return resolveProjectKind({ overhead: row.is_overhead, type: row.type, budget: row.budget_minor != null });
}

export function kindLabel(kind: ProjectKind): string {
  return PROJECT_KINDS.find((entry) => entry.kind === kind)?.label ?? "";
}

/** FLOW-1410: one word of the owner's type that only names the row's own kind ("flip" under שיפוץ). */
function namesOwnKind(part: string, kind: ProjectKind): boolean {
  return !/\s/u.test(part.trim()) && kindFromType(part) === kind;
}

/**
 * FLOW-1410 (DESIGN-RULES §3.7): the row's hint drops what its group head already says. The owner's type keeps the
 * parts that add something ("מושכר", "תשלום 2 מתוך 4"), a new project says "חדש", and a finished one says nothing
 * (its tick and "רווח כולל" do). Undefined when nothing is left, so the title centres.
 */
export function projectHint(row: ProjectCashRow): string | undefined {
  const kind = rowKind(row);
  const parts = (row.type ?? "")
    .split("·")
    .map((part) => part.trim())
    .filter((part) => part !== "" && !namesOwnKind(part, kind));
  if (row.status !== "finished") {
    const status = projectStatusWord(row);
    if (status != null) parts.push(status);
  }
  return parts.length > 0 ? parts.join(" · ") : undefined;
}

/** The list's filter, in the board's order: פעילים, הסתיימו, הכול. */
export type ProjectsFilter = "active" | "finished" | "all";

export type ProjectKindGroup = { kind: ProjectKind; title: string; rows: ProjectCashRow[]; net: number };

/**
 * FLOW-1044: the list's rows in groups by kind (שיפוץ, השכרה, פרויקט, תקורה), each with the month's net in the
 * list's currency. Active rows keep the list's order (orderActiveProjects); finished ones follow, the latest
 * finished first. The overhead project counts as active. A kind with no row is left out.
 */
export function groupProjectRows(rows: readonly ProjectCashRow[], filter: ProjectsFilter, currency: string): ProjectKindGroup[] {
  const active = filter === "finished" ? [] : [
    ...orderActiveProjects([...rows], currency),
    ...rows.filter((row) => row.is_overhead && row.status === "active"),
  ];
  const finished = filter === "active" ? [] : rows
    .filter((row) => row.status === "finished")
    .sort((a, b) => (b.finished_on ?? "").localeCompare(a.finished_on ?? "") || a.name.localeCompare(b.name, "he"));
  const ordered = [...active, ...finished];
  return PROJECT_KINDS.flatMap(({ kind, label }) => {
    const inKind = ordered.filter((row) => rowKind(row) === kind);
    if (inKind.length === 0) return [];
    return [{ kind, title: label, rows: inKind, net: inKind.reduce((sum, row) => sum + netIn(row.cash, currency), 0) }];
  });
}

/** The band's figures: the month's in, out and net across every project, in the list's currency. */
export function projectsMonthTotals(month: NonNullable<ProjectsCashMonth>): { in: number; out: number; net: number } {
  const lines = month.projects.flatMap((row) => row.cash.filter((line) => line.currency === month.base_currency));
  return {
    in: lines.reduce((sum, line) => sum + line.in_minor, 0),
    out: lines.reduce((sum, line) => sum + line.out_minor, 0),
    net: lines.reduce((sum, line) => sum + line.net_minor, 0),
  };
}

/** Spent against the budget, as a whole percent; null with no budget. */
export function budgetPercent(row: Pick<ProjectCashRow, "budget_minor" | "spent_minor">): number | null {
  if (row.budget_minor == null || row.budget_minor <= 0) return null;
  return Math.floor((row.spent_minor * 100) / row.budget_minor);
}

/** The attention card's line: a budget past this share is worth a look. */
export const BUDGET_ALERT_PERCENT = 80;

/** One month of the lines with no project: its rows, newest first, and their net in the first currency. */
export type UnassignedGroup = { month: string; rows: SearchRow[]; net: bigint; currency: string };

/**
 * FLOW-1044: the lines with no project, in month groups, newest month first, each with its count and its net
 * (income minus expenses) in its first line's currency. A kept-out line counts nothing, as in search.
 */
export function groupUnassignedRows(rows: readonly SearchRow[]): UnassignedGroup[] {
  const byMonth = new Map<string, SearchRow[]>();
  for (const row of rows) {
    const month = row.doc_date.slice(0, 7);
    byMonth.set(month, [...(byMonth.get(month) ?? []), row]);
  }
  return [...byMonth.entries()]
    .sort(([a], [b]) => b.localeCompare(a))
    .map(([month, inMonth]) => {
      const currency = inMonth[0]?.currency ?? "ILS";
      const net = inMonth
        .filter((row) => row.currency === currency && !row.kept_out)
        .reduce((sum, row) => sum + (row.direction === "income" ? abs(row.amount_net) : -abs(row.amount_net)), 0n);
      return { month, rows: [...inMonth].sort((a, b) => b.doc_date.localeCompare(a.doc_date)), net, currency };
    });
}

function abs(minor: bigint): bigint {
  return minor < 0n ? -minor : minor;
}

/**
 * The project the picker offers first for a line: the active project whose name its category names (a category
 * kept for one property, "Lark Hill · repairs"). Null when no category points to one, or several do.
 */
export function suggestedProject<T extends { id: string; name: string }>(categoryName: string | null, projects: readonly T[]): T | null {
  if (categoryName == null || categoryName.trim() === "") return null;
  const text = categoryName.toLowerCase();
  const named = projects.filter((project) => project.name.trim().length > 1 && text.includes(project.name.trim().toLowerCase()));
  return named.length === 1 ? (named[0] ?? null) : null;
}

/**
 * FLOW-1113: one payment of the month on the project page: a transaction once, whatever its parts (a loan payment's
 * interest, principal and escrow, a line split by category, a part counted in profit and one kept out). Its amount
 * is signed as money moved: positive in, negative out (a credit on an expense category is money in).
 */
export type MonthPayment = {
  key: string;
  transactionId: string;
  name: string;
  /** yyyy-mm-dd, its cash date (the latest of its parts). */
  date: string;
  /** Its parts' categories, each once, in the order the lines came. */
  categories: string[];
  currency: string;
  signedMinor: bigint;
  /** Any of its parts belongs to a recurring charge (FLOW-1035). */
  recurring: boolean;
};

/** A line's amount as money moved: the read's amount is positive on its own side, so a refund on יצא is negative. */
function signedLineMinor(line: Pick<CashLine, "side" | "amount_minor">): bigint {
  return line.side === "in" ? line.amount_minor : -line.amount_minor;
}

/** FLOW-1113: the month's lines as payments, each transaction once (per currency), newest first. */
export function monthPayments(lines: readonly CashLine[]): MonthPayment[] {
  const byKey = new Map<string, MonthPayment>();
  for (const line of lines) {
    const key = `${line.transaction_id}:${line.currency}`;
    const held = byKey.get(key);
    const category = line.category_name ?? null;
    if (held == null) {
      byKey.set(key, {
        key,
        transactionId: line.transaction_id,
        name: line.supplier_name ?? line.description,
        date: line.cash_month_date,
        categories: category == null ? [] : [category],
        currency: line.currency,
        signedMinor: signedLineMinor(line),
        recurring: line.recurring === true,
      });
      continue;
    }
    held.signedMinor += signedLineMinor(line);
    if (line.cash_month_date > held.date) held.date = line.cash_month_date;
    if (category != null && !held.categories.includes(category)) held.categories.push(category);
    held.recurring ||= line.recurring === true;
  }
  return [...byKey.values()].sort((a, b) => b.date.localeCompare(a.date));
}

/** The project page's filter, as on Home: הכול, קבועים, נותר לשלם. */
export type ProjectLinesFilter = "all" | "fixed" | "left";

export type ProjectLineGroups = {
  /** Recurring charges not in yet this month: the late ones first, then by their day. */
  left: ScheduleRow[];
  /** Recurring charges that arrived this month: under קבועים only (FLOW-1113: הכול lists their payments instead). */
  paid: ScheduleRow[];
  /**
   * FLOW-1112, FLOW-1113 (owner, 2026-11-08: "it is confusing to see same transaction in different places"): under
   * הכול, every payment of the month once, in and out, newest first, a recurring charge's marked; empty otherwise.
   */
  payments: MonthPayment[];
};

/**
 * FLOW-1044: the project page's month in groups, from the schedule's rows for the project and the month's
 * lines. FLOW-1112: הכול lists every payment of the month, a recurring charge's included, so a payer's other line
 * (a recurring tenant's water payment) is never hidden; FLOW-1113: each once, and the paid charges only under קבועים.
 */
export function projectLineGroups(schedule: readonly ScheduleRow[], lines: readonly CashLine[], projectId: string, filter: ProjectLinesFilter): ProjectLineGroups {
  const own = schedule.filter((row) => row.project_id === projectId);
  const left = own
    .filter((row) => row.state === "late" || row.state === "soon")
    .sort((a, b) => Number(b.state === "late") - Number(a.state === "late") || a.typical_day - b.typical_day);
  const paid = filter === "fixed" ? own.filter((row) => row.state === "arrived") : [];
  return { left, paid, payments: filter === "all" ? monthPayments(lines) : [] };
}
