// MCP tools: export_report's accounting reports (FLOW-1388, decision 0275): the trial balance, the general
// ledger (every account, or one account's lines), the journal, the cash flow statement and the depreciation
// schedule, as the same PDF, Excel, CSV or json files as the P&L. Each is a grid built from FLOW-1386's
// reads (mcp_trial_balance and its siblings), so the file shows the numbers the get_* tools return.
import { z } from "zod";
import type { GridRow, ReportGrid } from "../_shared/report_grid.ts";
import { displayDate, type GridPart, type ReportFile } from "../_shared/report_model.ts";
import { type BuiltReport, israelParts, renderFile } from "./tools_export.ts";
import { fail, isCalendarDate, READ_REFUSED, type ToolResult, type ToolRpc, UUID } from "./tools_args.ts";

export const LEDGER_EXPORT_KINDS = ["trial_balance", "general_ledger", "journal", "cash_flow", "depreciation_schedule"] as const;
type LedgerKind = typeof LEDGER_EXPORT_KINDS[number];

/** At most this many ledger lines (or journal entries) in one file. */
const MAX_LINES = 5000;
const tooLong = `more than ${String(MAX_LINES)} lines for one file: pick a shorter period`;

const DAY = z.string().refine(isCalendarDate, "a date, YYYY-MM-DD");
const ID = z.string().regex(UUID).transform((id) => id.toLowerCase());

const schema = z.object({
  kind: z.enum(LEDGER_EXPORT_KINDS),
  format: z.enum(["pdf", "xlsx", "csv", "json"]).default("pdf"),
  from: DAY.nullish(),
  to: DAY.nullish(),
  as_of: DAY.nullish(),
  year_start: DAY.nullish(),
  year: z.number().int().min(1950).max(2200).nullish(),
  account_id: ID.nullish(),
  project_id: ID.nullish(),
}).strict();

type Args = z.infer<typeof schema>;

const TYPE_LABEL: Record<string, string> = { asset: "נכסים", liability: "התחייבויות", equity: "הון", income: "הכנסות", expense: "הוצאות" };
const TYPE_ORDER = ["asset", "liability", "equity", "income", "expense"];

class Refusal extends Error {
  constructor(readonly result: ToolResult) {
    super("refused");
  }
}

function isObject(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function list(value: unknown): Record<string, unknown>[] {
  return Array.isArray(value) ? value.filter(isObject) : [];
}

function big(value: unknown): bigint {
  if (typeof value === "number" && Number.isFinite(value)) return BigInt(Math.trunc(value));
  if (typeof value === "string" && /^-?\d+$/.test(value)) return BigInt(value);
  return 0n;
}

function text(value: unknown): string {
  return typeof value === "string" ? value : "";
}

function row(kind: GridRow["kind"], label: string, cells: (bigint | null)[]): GridRow {
  return { kind, label, cells, total: null };
}

function grid(currency: string, columns: string[], rows: GridRow[], notes: string[] = []): ReportGrid {
  return { report: "balance", by: "total", currency, columns, hasTotal: false, rows, kpis: [], notes };
}

function argsProblem(a: Args): string | null {
  const period = a.kind === "general_ledger" || a.kind === "journal" || a.kind === "cash_flow";
  if (period && (a.from == null || a.to == null)) return `${a.kind} needs from and to`;
  if (!period && (a.from != null || a.to != null)) return "from and to are for general_ledger, journal and cash_flow";
  if (a.from != null && a.to != null && a.from > a.to) return "from is after to";
  if (a.year_start != null && a.as_of != null && a.year_start > a.as_of) return "year_start is after as_of";
  if (a.account_id != null && a.kind !== "general_ledger") return "account_id is for general_ledger";
  if (a.year != null && a.kind !== "depreciation_schedule") return "year is for depreciation_schedule";
  if ((a.as_of != null || a.year_start != null) && a.kind !== "trial_balance") return "as_of and year_start are for trial_balance";
  return null;
}

async function read(rpc: ToolRpc, name: string, body: Record<string, unknown>): Promise<Record<string, unknown>> {
  const result = await rpc(name, body);
  // Another company's project raises P0002, which PostgREST answers with 404.
  if (result.status === 404) throw new Refusal(fail("not_found", "project not found"));
  if (result.status >= 400) throw new Refusal(fail("refused", READ_REFUSED));
  if (result.json == null) throw new Refusal(fail("not_found", "account not found"));
  if (!isObject(result.json)) throw new Refusal(fail("refused", READ_REFUSED));
  return result.json;
}

/** Accounts grouped by type, a section row before each type. */
function byType(accounts: Record<string, unknown>[], cells: (a: Record<string, unknown>) => (bigint | null)[]): GridRow[] {
  const rows: GridRow[] = [];
  const types = [...new Set(accounts.map((a) => text(a.type)))].sort((x, y) => TYPE_ORDER.indexOf(x) - TYPE_ORDER.indexOf(y));
  for (const type of types) {
    rows.push(row("section", TYPE_LABEL[type] ?? type, []));
    for (const a of accounts.filter((x) => text(x.type) === type)) rows.push(row("row", text(a.name), cells(a)));
  }
  return rows;
}

async function trialBalance(rpc: ToolRpc, a: Args) {
  const body = await read(rpc, "mcp_trial_balance", { p_as_of: a.as_of ?? null, p_year_start: a.year_start ?? null, p_project_id: a.project_id ?? null });
  const asOf = text(body.as_of);
  const grids = list(body.currencies).map((c) => {
    const rows = byType(list(c.accounts), (x) => [big(x.debit_minor), big(x.credit_minor)]);
    rows.push(row("net", "סה״כ", [big(c.total_debit_minor), big(c.total_credit_minor)]));
    return grid(text(c.currency), ["חובה", "זכות"], rows, c.balanced === false ? ["החובה והזכות אינם שווים."] : [`הכנסות והוצאות מ־${displayDate(text(body.year_start))}; הרווח שלפני כן בשורת העודפים.`]);
  });
  return { title: "מאזן בוחן", key: "trial_balance", fileKind: "מאזן-בוחן", report: "balance" as const, when: `נכון ל־${displayDate(asOf)}`, fileWhen: asOf, grids, empty: "אין עדיין יתרות עד התאריך הזה." };
}

// FLOW-870: rows counts the file's rows an item makes (a journal entry is its heading and its legs).
async function pages(rpc: ToolRpc, name: string, body: Record<string, unknown>, key: string, size: number, rows = (_: Record<string, unknown>) => 1) {
  const out: Record<string, unknown>[] = [];
  let first: Record<string, unknown> | null = null;
  let count = 0;
  for (;;) {
    const page = await read(rpc, name, { ...body, p_limit: size, p_offset: out.length });
    first ??= page;
    const got = list(page[key]);
    out.push(...got);
    count += got.reduce((sum, item) => sum + rows(item), 0);
    if (count > MAX_LINES) throw new Refusal(fail("validation", tooLong));
    if (page.has_more !== true || got.length === 0) break;
  }
  return { first: first ?? {}, items: out };
}

async function generalLedger(rpc: ToolRpc, a: Args) {
  const when = `${displayDate(a.from ?? "")}–${displayDate(a.to ?? "")}`;
  const base = { p_from: a.from, p_to: a.to, p_project_id: a.project_id ?? null, p_currency: null };
  if (a.account_id == null) {
    const body = await read(rpc, "mcp_general_ledger", { ...base, p_account_id: null, p_limit: 100, p_offset: 0 });
    const accounts = list(body.accounts);
    const currencies = [...new Set(accounts.map((x) => text(x.currency)))].sort();
    const grids = currencies.map((currency) =>
      grid(currency, ["פתיחה", "חובה", "זכות", "סגירה"], byType(accounts.filter((x) => text(x.currency) === currency), (x) => [big(x.opening_minor), big(x.debit_minor), big(x.credit_minor), big(x.closing_minor)]), ["יתרות: חובה בפלוס, זכות במינוס."])
    );
    return { title: "כרטסת חשבונות", key: "general_ledger", fileKind: "כרטסת", report: "pnl" as const, when, fileWhen: `${a.from}_${a.to}`, grids, empty: "אין תנועות בתקופה הזאת." };
  }
  // FLOW-1396: one read of the account's lines, one more than a file holds, so too long a period is refused after one read.
  const first = await read(rpc, "mcp_general_ledger", { ...base, p_account_id: a.account_id, p_limit: MAX_LINES + 1, p_offset: 0 });
  const items = list(first.lines);
  if (items.length > MAX_LINES) throw new Refusal(fail("validation", tooLong));
  const account = isObject(first.account) ? text(first.account.name) : "";
  const opening = list(first.opening);
  // A currency with an opening balance and no line in the period still gets its grid.
  const currencies = [...new Set([...items, ...opening].map((x) => text(x.currency)))].sort();
  const grids = currencies.map((currency) => {
    const open = big(opening.find((o) => text(o.currency) === currency)?.balance_minor);
    const rows: GridRow[] = [row("sub", "יתרת פתיחה", [null, null, open])];
    for (const line of items.filter((x) => text(x.currency) === currency)) {
      const label = [displayDate(text(line.date)), text(line.description), text(line.reference), text(line.project_name)].filter((v) => v !== "").join(" · ");
      rows.push(row("row", label, [big(line.debit_minor), big(line.credit_minor), big(line.balance_minor)]));
    }
    return grid(currency, ["חובה", "זכות", "יתרה"], rows);
  });
  return { title: `כרטסת: ${account}`, key: "general_ledger", fileKind: "כרטסת", report: "pnl" as const, when, fileWhen: `${a.from}_${a.to}`, grids, empty: "אין תנועות בחשבון בתקופה הזאת." };
}

async function journal(rpc: ToolRpc, a: Args) {
  const { items } = await pages(rpc, "mcp_journal", { p_from: a.from, p_to: a.to, p_project_id: a.project_id ?? null }, "entries", 200, (entry) => 1 + list(entry.legs).length);
  const currencies = [...new Set(items.map((x) => text(x.currency)))].sort();
  const grids = currencies.map((currency) => {
    const rows: GridRow[] = [];
    for (const entry of items.filter((x) => text(x.currency) === currency)) {
      rows.push(row("section", [displayDate(text(entry.date)), text(entry.description), text(entry.reference)].filter((v) => v !== "").join(" · "), []));
      for (const leg of list(entry.legs)) rows.push(row("child", text(leg.account_name), [big(leg.debit_minor), big(leg.credit_minor)]));
    }
    return grid(currency, ["חובה", "זכות"], rows);
  });
  return { title: "יומן", key: "journal", fileKind: "יומן", report: "pnl" as const, when: `${displayDate(a.from ?? "")}–${displayDate(a.to ?? "")}`, fileWhen: `${a.from}_${a.to}`, grids, empty: "אין תנועות בתקופה הזאת." };
}

async function cashFlow(rpc: ToolRpc, a: Args) {
  const body = await read(rpc, "mcp_cash_flow_statement", { p_from: a.from, p_to: a.to, p_project_id: a.project_id ?? null });
  const grids = list(body.currencies).map((c) => {
    const rows: GridRow[] = [];
    const section = (title: string, part: unknown, subtitle: string, lead: GridRow[] = []) => {
      rows.push(row("section", title, []));
      rows.push(...lead);
      for (const change of list(isObject(part) ? part.changes : [])) rows.push(row("child", text(change.name), [big(change.amount_minor)]));
      rows.push(row("sub", subtitle, [big(isObject(part) ? part.total_minor : 0)]));
    };
    section("פעילות שוטפת", c.operating, "מזומנים מפעילות שוטפת", [row("row", "רווח", [big(c.net_income_minor)]), row("row", "פחת", [big(c.depreciation_minor)])]);
    section("פעילות השקעה", c.investing, "מזומנים מפעילות השקעה");
    section("פעילות מימון", c.financing, "מזומנים מפעילות מימון");
    rows.push(row("net", "שינוי במזומנים", [big(c.net_change_minor)]));
    rows.push(row("row", "יתרת מזומנים בפתיחה", [big(c.cash_opening_minor)]));
    rows.push(row("row", "יתרת מזומנים בסגירה", [big(c.cash_closing_minor)]));
    return grid(text(c.currency), ["סכום"], rows, c.reconciles === false ? ["השינוי אינו מתאים לשינוי בחשבונות הבנק."] : ["שיטה עקיפה; מתאים לשינוי בחשבונות הבנק."]);
  });
  return { title: "תזרים מזומנים", key: "cash_flow", fileKind: "תזרים-מזומנים", report: "pnl" as const, when: `${displayDate(a.from ?? "")}–${displayDate(a.to ?? "")}`, fileWhen: `${a.from}_${a.to}`, grids, empty: "אין תנועות בתקופה הזאת." };
}

async function depreciationSchedule(rpc: ToolRpc, a: Args) {
  const body = await read(rpc, "mcp_depreciation_schedule", { p_year: a.year ?? null, p_project_id: a.project_id ?? null });
  const year = String(body.year ?? "");
  const assets = list(body.assets);
  const currencies = [...new Set(assets.map((x) => text(x.currency)))].sort();
  const grids = currencies.map((currency) => {
    const mine = assets.filter((x) => text(x.currency) === currency);
    const cells = (x: Record<string, unknown>) => [big(x.cost_basis_minor), big(x.accumulated_start_minor), big(x.depreciation_minor), big(x.accumulated_end_minor), big(x.net_book_value_end_minor)];
    const rows = mine.map((x) => row("row", [text(x.name), text(x.project_name)].filter((v) => v !== "").join(" · "), cells(x)));
    const sum = (i: number) => mine.reduce((acc, x) => acc + (cells(x)[i] ?? 0n), 0n);
    rows.push(row("net", "סה״כ", [sum(0), sum(1), sum(2), sum(3), sum(4)]));
    const planned = mine.reduce((acc, x) => acc + big(x.planned_minor), 0n);
    return grid(currency, ["עלות", "פחת שנצבר בתחילה", "פחת השנה", "פחת שנצבר בסוף", "ערך בספרים"], rows, planned > 0n ? ["פחת השנה כולל חודשים שעוד לא נרשמו (נרשמים בסוף כל חודש)."] : []);
  });
  return { title: "לוח פחת", key: "depreciation_schedule", fileKind: "לוח-פחת", report: "balance" as const, when: `שנת ${year}`, fileWhen: year, grids, empty: "אין רכוש קבוע בשנה הזאת." };
}

const BUILDERS: Record<LedgerKind, (rpc: ToolRpc, a: Args) => Promise<Omit<GridPart, "kind" | "by" | "scope" | "basis">>> = {
  trial_balance: trialBalance,
  general_ledger: generalLedger,
  journal,
  cash_flow: cashFlow,
  depreciation_schedule: depreciationSchedule,
};

export function isLedgerExport(args: Record<string, unknown>): boolean {
  return (LEDGER_EXPORT_KINDS as readonly unknown[]).includes(args.kind);
}

/** The arguments, then the file; a refusal names the argument that failed. */
export async function buildLedgerExport(args: Record<string, unknown>, rpc: ToolRpc, now: Date): Promise<{ built: BuiltReport; format: string } | ToolResult> {
  const parsed = schema.safeParse(args);
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    const field = issue?.path.join(".");
    return fail("validation", field ? `${field}: ${issue.message}` : issue?.message ?? "validation");
  }
  const problem = argsProblem(parsed.data);
  if (problem != null) return fail("validation", problem);
  try {
    const clock = israelParts(now);
    const today = `${clock.year}-${clock.month}-${clock.day}`;
    const named = await rpc("mcp_company_header", { p_today: today });
    if (named.status >= 400) throw new Refusal(fail("refused", READ_REFUSED));
    const company = isObject(named.json) && typeof named.json.name === "string" ? named.json.name : "Flow";
    let scope = "כל הפרויקטים";
    if (parsed.data.project_id != null) {
      const project = list(isObject(named.json) ? named.json.projects : []).find((p) => text(p.id).toLowerCase() === parsed.data.project_id);
      if (project == null) throw new Refusal(fail("not_found", "project not found"));
      scope = text(project.name);
    }
    // Defaults on the same (Israel) date as the P&L and the balance sheet, not the database's UTC date.
    const a: Args = parsed.data.kind === "trial_balance"
      ? { ...parsed.data, as_of: parsed.data.as_of ?? today }
      : parsed.data.kind === "depreciation_schedule"
      ? { ...parsed.data, year: parsed.data.year ?? Number(clock.year) }
      : parsed.data;
    const part = await BUILDERS[a.kind](rpc, a);
    const file: ReportFile = {
      company,
      createdAt: `${clock.day}/${clock.month}/${clock.year} ${clock.hour}:${clock.minute}`,
      parts: [{ kind: "grid", by: "total", scope, basis: null, ...part }],
    };
    return { built: await renderFile(file, parsed.data.format), format: parsed.data.format };
  } catch (error) {
    if (error instanceof Refusal) return error.result;
    throw error;
  }
}
