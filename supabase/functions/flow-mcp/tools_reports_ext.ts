// MCP tools: the extended reports (FLOW-1386, decision 0275), MCP only. get_trial_balance,
// get_general_ledger, get_journal, get_cash_flow_statement and get_depreciation_schedule read the
// ledger legs in SQL (mcp_trial_balance and its siblings). get_pnl_comparison and
// get_balance_sheet_comparison compose the existing statements (get_pnl_statement, mcp_balance_sheet)
// for two periods or dates, or month by month. Any member reads.
import { z } from "zod";
import { fail, isCalendarDate, ok, READ_REFUSED, type ToolResult, type ToolRpc, UUID } from "./tools_args.ts";

export const REPORT_EXT_READS = [
  "get_trial_balance",
  "get_general_ledger",
  "get_journal",
  "get_cash_flow_statement",
  "get_depreciation_schedule",
  "get_pnl_comparison",
  "get_balance_sheet_comparison",
] as const;

export const REPORT_EXT_ALLOWED: Record<string, Set<string>> = {
  get_trial_balance: new Set(["as_of", "year_start", "project_id"]),
  get_general_ledger: new Set(["from", "to", "account_id", "project_id", "currency", "limit", "offset"]),
  get_journal: new Set(["from", "to", "project_id", "limit", "offset"]),
  get_cash_flow_statement: new Set(["from", "to", "project_id"]),
  get_depreciation_schedule: new Set(["year", "project_id"]),
  get_pnl_comparison: new Set(["from", "to", "compare", "project_id", "basis"]),
  get_balance_sheet_comparison: new Set(["as_of", "compare_as_of", "project_id"]),
};

const ID = z.string().regex(UUID).transform((id) => id.toLowerCase());
const DAY = z.string().refine(isCalendarDate, "a date, YYYY-MM-DD");
const PERIOD = { from: DAY, to: DAY };
const inOrder = (b: { from: string; to: string }) => b.from <= b.to;

const schemas = {
  get_trial_balance: z.object({ as_of: DAY.nullish(), year_start: DAY.nullish(), project_id: ID.nullish() }).strict()
    .refine((b) => b.year_start == null || b.as_of == null || b.year_start <= b.as_of, "year_start is after as_of"),
  get_general_ledger: z.object({
    ...PERIOD,
    account_id: ID.nullish(),
    project_id: ID.nullish(),
    currency: z.string().regex(/^[A-Z]{3}$/).nullish(),
    limit: z.number().int().min(1).max(500).nullish(),
    offset: z.number().int().min(0).max(1_000_000).nullish(),
  }).strict().refine(inOrder, "from is after to"),
  get_journal: z.object({
    ...PERIOD,
    project_id: ID.nullish(),
    limit: z.number().int().min(1).max(200).nullish(),
    offset: z.number().int().min(0).max(1_000_000).nullish(),
  }).strict().refine(inOrder, "from is after to"),
  get_cash_flow_statement: z.object({ ...PERIOD, project_id: ID.nullish() }).strict().refine(inOrder, "from is after to"),
  get_depreciation_schedule: z.object({ year: z.number().int().min(1950).max(2200).nullish(), project_id: ID.nullish() }).strict(),
  get_pnl_comparison: z.object({
    ...PERIOD,
    compare: z.enum(["previous_period", "previous_year", "months"]),
    project_id: ID.nullish(),
    basis: z.enum(["cash", "invoiced"]).nullish(),
  }).strict().refine(inOrder, "from is after to"),
  get_balance_sheet_comparison: z.object({ as_of: DAY, compare_as_of: DAY, project_id: ID.nullish() }).strict(),
};

function isObject(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function problem(error: z.ZodError): ToolResult {
  const issue = error.issues[0];
  const field = issue?.path.join(".");
  return fail("validation", field ? `${field}: ${issue.message}` : issue?.message ?? "validation");
}

// Dates as UTC calendar days.
function day(iso: string): Date {
  return new Date(`${iso}T00:00:00Z`);
}
function iso(date: Date): string {
  return date.toISOString().slice(0, 10);
}
function addDays(value: string, days: number): string {
  const d = day(value);
  d.setUTCDate(d.getUTCDate() + days);
  return iso(d);
}
function addYears(value: string, years: number): string {
  const d = day(value);
  const month = d.getUTCMonth();
  d.setUTCFullYear(d.getUTCFullYear() + years);
  if (d.getUTCMonth() !== month) d.setUTCDate(0); // 29 February to 28 February
  return iso(d);
}
function daysBetween(from: string, to: string): number {
  return Math.round((day(to).getTime() - day(from).getTime()) / 86_400_000);
}

/** The months from..to, each clipped to the period. At most 24. */
export function monthsOf(from: string, to: string): { from: string; to: string; month: string }[] {
  const out: { from: string; to: string; month: string }[] = [];
  let start = from;
  while (start <= to && out.length < 25) {
    const d = day(start);
    const end = iso(new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)));
    out.push({ from: start, to: end < to ? end : to, month: start.slice(0, 7) });
    start = addDays(end, 1);
  }
  return out;
}

type Line = { key: string; id: string | null; name: string | null; kind: "income" | "expense"; amount: number };
type Statement = { currency: string; income: number; expense: number; net: number; lines: Line[] };

function statementsOf(body: Record<string, unknown>): Statement[] {
  const out: Statement[] = [];
  for (const row of Array.isArray(body.currencies) ? body.currencies : []) {
    if (!isObject(row)) continue;
    const lines: Line[] = [];
    for (const kind of ["income", "expense"] as const) {
      for (const cat of Array.isArray(row[kind]) ? row[kind] : []) {
        if (!isObject(cat)) continue;
        const id = typeof cat.id === "string" ? cat.id : null;
        lines.push({ key: `${kind}:${id ?? "none"}`, id, name: typeof cat.name === "string" ? cat.name : null, kind, amount: Number(cat.amount_minor ?? 0) });
      }
    }
    out.push({
      currency: String(row.currency),
      income: Number(row.income_minor ?? 0),
      expense: Number(row.expense_minor ?? 0),
      net: Number(row.net_minor ?? 0),
      lines,
    });
  }
  return out;
}

function change(current: number, previous: number) {
  return {
    current_minor: current,
    previous_minor: previous,
    change_minor: current - previous,
    change_percent: previous === 0 ? null : Math.round(((current - previous) / Math.abs(previous)) * 1000) / 10,
  };
}

type Settled<R> = { v: R } | { e: unknown };
const settle = <R,>(read: Promise<R>): Promise<Settled<R>> => read.then((v) => ({ v }), (e: unknown) => ({ e }));
const refused = (r: unknown) => isObject(r) && "structuredContent" in r;
/** The answer of a settled read, as a sequential await gives it: its error is thrown. */
function got<R>(x: Settled<R>): R {
  if ("e" in x) throw x.e;
  return x.v;
}

/**
 * FLOW-1396: runs fn over the items at most 4 at a time, started in item order. Once a read is a refusal or
 * throws, nothing more is started. Each read is settled, so the caller walks the items in order exactly as a
 * sequential loop would: the first refusal answers, or the first error is thrown.
 */
async function inOrder4<T, R>(items: T[], fn: (item: T) => Promise<R>): Promise<(Settled<R> | undefined)[]> {
  const out: (Settled<R> | undefined)[] = new Array(items.length).fill(undefined);
  let next = 0;
  let failed = false;
  const worker = async () => {
    while (!failed && next < items.length) {
      const i = next++;
      const x = await settle(fn(items[i]));
      out[i] = x;
      if ("e" in x || refused(x.v)) failed = true;
    }
  };
  await Promise.all(Array.from({ length: Math.min(4, items.length) }, worker));
  return out;
}

async function pnlOf(rpc: ToolRpc, from: string, to: string, project: string | null, basis: string | null) {
  const result = await rpc("get_pnl_statement", { p_from: from, p_to: to, p_project_id: project, p_by_project: false, p_basis: basis });
  if (result.status >= 400) return fail("refused", READ_REFUSED);
  if (result.json == null) return fail("not_found", "not found");
  if (!isObject(result.json) || !Array.isArray(result.json.currencies)) return fail("refused", READ_REFUSED);
  return result.json;
}

async function pnlComparison(args: z.infer<typeof schemas.get_pnl_comparison>, rpc: ToolRpc): Promise<ToolResult> {
  const project = args.project_id ?? null;
  const basis = args.basis ?? null;
  if (args.compare === "months") {
    const months = monthsOf(args.from, args.to);
    if (months.length > 24) return fail("validation", "months: at most 24 months");
    // FLOW-1396: the months are read together (all start at once, in month order); the first month that fails answers.
    const bodies = await inOrder4(months, (m) => pnlOf(rpc, m.from, m.to, project, basis));
    const columns: { month: string; from: string; to: string; statements: Statement[] }[] = [];
    for (const [i, m] of months.entries()) {
      const settled = bodies[i];
      if (settled === undefined) break; // never started: an earlier month failed first
      const body = got(settled);
      if ("structuredContent" in body) return body as ToolResult;
      columns.push({ month: m.month, from: m.from, to: m.to, statements: statementsOf(body) });
    }
    const currencies = [...new Set(columns.flatMap((c) => c.statements.map((s) => s.currency)))].sort();
    return ok({
      from: args.from,
      to: args.to,
      compare: "months",
      basis: basis,
      project_id: project,
      months: columns.map((c) => ({ month: c.month, from: c.from, to: c.to })),
      currencies: currencies.map((currency) => {
        const per = columns.map((c) => c.statements.find((s) => s.currency === currency));
        const keys = new Map<string, Line>();
        for (const s of per) for (const line of s?.lines ?? []) if (!keys.has(line.key)) keys.set(line.key, line);
        return {
          currency,
          income_minor: per.map((s) => s?.income ?? 0),
          expense_minor: per.map((s) => s?.expense ?? 0),
          net_minor: per.map((s) => s?.net ?? 0),
          lines: [...keys.values()].map((line) => ({
            kind: line.kind,
            category_id: line.id,
            name: line.name,
            amount_minor: per.map((s) => s?.lines.find((l) => l.key === line.key)?.amount ?? 0),
          })),
        };
      }),
    });
  }

  const length = daysBetween(args.from, args.to);
  const previous = args.compare === "previous_year"
    ? { from: addYears(args.from, -1), to: addYears(args.to, -1) }
    : { from: addDays(args.from, -(length + 1)), to: addDays(args.from, -1) };
  const [currentRead, previousRead] = await Promise.all([
    settle(pnlOf(rpc, args.from, args.to, project, basis)),
    settle(pnlOf(rpc, previous.from, previous.to, project, basis)),
  ]);
  // As the sequential reads were: the current period answers first, the previous one only after it passed.
  const currentBody = got(currentRead);
  if ("structuredContent" in currentBody) return currentBody as ToolResult;
  const previousBody = got(previousRead);
  if ("structuredContent" in previousBody) return previousBody as ToolResult;
  const now = statementsOf(currentBody);
  const before = statementsOf(previousBody);
  const currencies = [...new Set([...now, ...before].map((s) => s.currency))].sort();
  return ok({
    from: args.from,
    to: args.to,
    compare: args.compare,
    previous_from: previous.from,
    previous_to: previous.to,
    basis: currentBody.basis ?? basis,
    project_id: project,
    currencies: currencies.map((currency) => {
      const a = now.find((s) => s.currency === currency);
      const b = before.find((s) => s.currency === currency);
      const keys = new Map<string, Line>();
      for (const line of [...(a?.lines ?? []), ...(b?.lines ?? [])]) if (!keys.has(line.key)) keys.set(line.key, line);
      return {
        currency,
        income: change(a?.income ?? 0, b?.income ?? 0),
        expense: change(a?.expense ?? 0, b?.expense ?? 0),
        net: change(a?.net ?? 0, b?.net ?? 0),
        lines: [...keys.values()].map((line) => ({
          kind: line.kind,
          category_id: line.id,
          name: line.name,
          ...change(a?.lines.find((l) => l.key === line.key)?.amount ?? 0, b?.lines.find((l) => l.key === line.key)?.amount ?? 0),
        })).sort((x, y) => Math.abs(y.change_minor) - Math.abs(x.change_minor)),
      };
    }),
  });
}

type Balance = { section: string; account_id: string | null; name: string; balance: number };

function balancesOf(body: Record<string, unknown>): Map<string, { totals: Record<string, number>; accounts: Balance[] }> {
  const out = new Map<string, { totals: Record<string, number>; accounts: Balance[] }>();
  for (const row of Array.isArray(body.currencies) ? body.currencies : []) {
    if (!isObject(row)) continue;
    const accounts: Balance[] = [];
    const totals: Record<string, number> = {};
    for (const section of ["assets", "liabilities", "equity"]) {
      const part = row[section];
      if (!isObject(part)) continue;
      totals[section] = Number(part.total_minor ?? 0);
      for (const a of Array.isArray(part.accounts) ? part.accounts : []) {
        if (!isObject(a)) continue;
        accounts.push({ section, account_id: typeof a.account_id === "string" ? a.account_id : null, name: String(a.name ?? ""), balance: Number(a.balance_minor ?? 0) });
      }
    }
    totals.retained_earnings = Number(row.retained_earnings_minor ?? 0);
    out.set(String(row.currency), { totals, accounts });
  }
  return out;
}

async function balanceSheetComparison(args: z.infer<typeof schemas.get_balance_sheet_comparison>, rpc: ToolRpc): Promise<ToolResult> {
  const read = async (asOf: string) => {
    const result = await rpc("mcp_balance_sheet", { p_as_of: asOf, p_project_id: args.project_id ?? null });
    // Another company's project, or an unknown one, raises P0002: PostgREST answers 404.
    if (result.status === 404) return "not_found" as const;
    if (result.status >= 400) return null;
    return isObject(result.json) && Array.isArray(result.json.currencies) ? result.json : null;
  };
  const [a, b] = await Promise.all([read(args.as_of), read(args.compare_as_of)]);
  if (a === "not_found" || b === "not_found") return fail("not_found", "project not found");
  if (a == null || b == null) return fail("refused", READ_REFUSED);
  const now = balancesOf(a);
  const before = balancesOf(b);
  const currencies = [...new Set([...now.keys(), ...before.keys()])].sort();
  return ok({
    as_of: args.as_of,
    compare_as_of: args.compare_as_of,
    project_id: args.project_id ?? null,
    currencies: currencies.map((currency) => {
      const x = now.get(currency) ?? { totals: {}, accounts: [] };
      const y = before.get(currency) ?? { totals: {}, accounts: [] };
      const keys = new Map<string, Balance>();
      for (const acct of [...x.accounts, ...y.accounts]) {
        const key = `${acct.section}:${acct.account_id ?? acct.name}`;
        if (!keys.has(key)) keys.set(key, acct);
      }
      const totals: Record<string, ReturnType<typeof change>> = {};
      for (const name of ["assets", "liabilities", "equity", "retained_earnings"]) totals[name] = change(x.totals[name] ?? 0, y.totals[name] ?? 0);
      return {
        currency,
        totals,
        accounts: [...keys.entries()].map(([key, acct]) => ({
          section: acct.section,
          account_id: acct.account_id,
          name: acct.name,
          ...change(
            x.accounts.find((c) => `${c.section}:${c.account_id ?? c.name}` === key)?.balance ?? 0,
            y.accounts.find((c) => `${c.section}:${c.account_id ?? c.name}` === key)?.balance ?? 0,
          ),
        })),
      };
    }),
  });
}

export async function reportExtRead(
  name: typeof REPORT_EXT_READS[number],
  args: Record<string, unknown>,
  rpc: ToolRpc,
): Promise<ToolResult> {
  const parsed = schemas[name].safeParse(args);
  if (!parsed.success) return problem(parsed.error);
  const a = parsed.data as Record<string, unknown>;
  if (name === "get_pnl_comparison") return pnlComparison(parsed.data as z.infer<typeof schemas.get_pnl_comparison>, rpc);
  if (name === "get_balance_sheet_comparison") return balanceSheetComparison(parsed.data as z.infer<typeof schemas.get_balance_sheet_comparison>, rpc);

  let rpcName: string;
  let body: Record<string, unknown>;
  if (name === "get_trial_balance") {
    rpcName = "mcp_trial_balance";
    body = { p_as_of: a.as_of ?? null, p_year_start: a.year_start ?? null, p_project_id: a.project_id ?? null };
  } else if (name === "get_general_ledger") {
    rpcName = "mcp_general_ledger";
    body = {
      p_from: a.from,
      p_to: a.to,
      p_account_id: a.account_id ?? null,
      p_project_id: a.project_id ?? null,
      p_currency: a.currency ?? null,
      p_limit: a.limit ?? 100,
      p_offset: a.offset ?? 0,
    };
  } else if (name === "get_journal") {
    rpcName = "mcp_journal";
    body = { p_from: a.from, p_to: a.to, p_project_id: a.project_id ?? null, p_limit: a.limit ?? 50, p_offset: a.offset ?? 0 };
  } else if (name === "get_cash_flow_statement") {
    rpcName = "mcp_cash_flow_statement";
    body = { p_from: a.from, p_to: a.to, p_project_id: a.project_id ?? null };
  } else {
    rpcName = "mcp_depreciation_schedule";
    body = { p_year: a.year ?? null, p_project_id: a.project_id ?? null };
  }
  const result = await rpc(rpcName, body);
  if (result.status >= 400) {
    const message = isObject(result.json) ? String(result.json.message ?? "") : "";
    if (message === "project not found") return fail("not_found", "project not found");
    return fail("refused", READ_REFUSED);
  }
  if (result.json == null) return fail("not_found", "account not found");
  if (!isObject(result.json)) return fail("refused", READ_REFUSED);
  return ok(result.json);
}
