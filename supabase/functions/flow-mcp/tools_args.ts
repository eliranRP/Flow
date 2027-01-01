// MCP tools: the shared result type, refusal codes and argument readers (dates, limits, money).
// Split out of tools.ts (FLOW-807). Decision 0080.

import { LOAN_TERM_MONTHS_MAX, type LoanScheduleRow } from "../../../packages/shared/src/loan-schedule.ts";
import { parseDecimalHalfEven, ungroupAmount } from "../../../packages/shared/src/money.ts";

const IDENTITY = new Set(["user_id", "p_user", "company_id", "sub", "mcp_tid"]);
export const READ_REFUSED = "The read was refused.";
export const WRITE_REFUSED = "The write was refused.";
const TOOL_CODES = new Set(["forbidden", "validation", "not_found", "conflict", "already_closed", "refused", "unavailable"]);
export const DATE = /^\d{4}-\d{2}-\d{2}$/;
export const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export type ToolRpc = (name: string, body: Record<string, unknown>) => Promise<{ status: number; json: unknown }>;
export type ToolInvoke = (fn: string, body: Record<string, unknown>) => Promise<{ status: number; json: unknown }>;
/** Keeps work running after the response is sent (EdgeRuntime.waitUntil). */
export type ToolDefer = (work: Promise<unknown>) => void;

export type ToolResult = {
  isError: boolean;
  structuredContent: { ok: true; data: unknown } | { ok: false; error: { code: string; message: string; detail?: string } };
  /** Files the result carries (export_report, FLOW-162): sent as embedded resources, base64. */
  files?: { name: string; mimeType: string; base64: string }[];
};

/** A refusal. `detail`, when given, names the rule that failed (FLOW-949); most refusals have none. */
export function fail(code: string, message: string, detail?: string): ToolResult {
  return { isError: true, structuredContent: { ok: false, error: detail === undefined ? { code, message } : { code, message, detail } } };
}

export function ok(data: unknown): ToolResult {
  return { isError: false, structuredContent: { ok: true, data } };
}

/** A client's own key, echoed in a refusal only when it is short and plain (FLOW-414). */
export function shownKey(key: string): string {
  return /^[A-Za-z0-9_.]{1,64}$/.test(key) ? key : "a field";
}

export function argsOf(input: unknown, allowed: Set<string>): Record<string, unknown> | ToolResult {
  if (input == null) return {};
  if (typeof input !== "object" || Array.isArray(input)) return fail("validation", "validation");
  const record = input as Record<string, unknown>;
  for (const key of Object.keys(record)) {
    // The key is named so a client can see which field to drop (FLOW-414).
    if (IDENTITY.has(key)) return fail("validation", `${key}: set by the connection, not an argument`);
    if (!allowed.has(key)) return fail("validation", `${shownKey(key)}: unknown field`);
  }
  return record;
}

/**
 * A bare `validation` from an amount or percent reader, renamed to say which field failed and
 * what it takes (FLOW-414). Any other result passes through.
 */
export function named<T>(value: T | ToolResult, field: string, takes: string): T | ToolResult {
  if (typeof value === "object" && value != null && "isError" in value) {
    const error = (value as ToolResult).structuredContent;
    if (!error.ok && error.error.code === "validation" && error.error.message === "validation") {
      return fail("validation", `${field}: ${takes}`);
    }
  }
  return value;
}

export function isFail(value: Record<string, unknown> | ToolResult): value is ToolResult {
  return "isError" in value;
}

export function limitOf(value: unknown, fallback: number): number | ToolResult {
  if (value == null) return fallback;
  if (typeof value !== "number" || !Number.isInteger(value) || value < 0 || value > 100) {
    return fail("validation", "validation");
  }
  return value;
}

/** FLOW-304. A line's bank details. Every field is null when the provider gave none. */
export const NO_LINE_META = {
  method: null,
  card_last4: null,
  card_name: null,
  memo: null,
  account: null,
  counterparty: null,
  bank_description: null,
} as const;

/**
 * Bank details for these ledger ids, keyed by id. A failed read fails the tool, so a
 * row never looks like it has no bank details when the read was refused.
 */
export async function lineMetaOf(rpc: ToolRpc, ids: string[]): Promise<Map<string, Record<string, unknown>> | ToolResult> {
  const wanted = [...new Set(ids.filter((id) => UUID.test(id)))];
  const found = new Map<string, Record<string, unknown>>();
  if (wanted.length === 0) return found;
  const result = await rpc("get_line_meta", { p_ids: wanted });
  if (result.status >= 400 || !Array.isArray(result.json)) return fail("refused", READ_REFUSED);
  for (const row of result.json as unknown[]) {
    if (row == null || typeof row !== "object" || Array.isArray(row)) continue;
    const { transaction_id: id, ...meta } = row as Record<string, unknown>;
    if (typeof id === "string") found.set(id, { ...NO_LINE_META, ...meta });
  }
  return found;
}

/** Adds meta to each row, read by the row's ledger id. */
export async function withLineMeta<T extends Record<string, unknown>>(
  rpc: ToolRpc,
  rows: T[],
  idOf: (row: T) => unknown,
): Promise<Array<T & { meta: Record<string, unknown> }> | ToolResult> {
  const metas = await lineMetaOf(rpc, rows.map(idOf).filter((id): id is string => typeof id === "string"));
  if (!(metas instanceof Map)) return metas;
  return rows.map((row) => {
    const id = idOf(row);
    return { ...row, meta: (typeof id === "string" ? metas.get(id) : undefined) ?? { ...NO_LINE_META } };
  });
}

export function offsetOf(value: unknown): number | ToolResult {
  if (value == null) return 0;
  if (typeof value !== "number" || !Number.isInteger(value) || value < 0) return fail("validation", "validation");
  return value;
}

export function dateOf(value: unknown): string | null | ToolResult {
  if (value == null) return null;
  if (typeof value !== "string" || !DATE.test(value)) return fail("validation", "validation");
  return value;
}

/** get_profit_months refuses a range of this many calendar months or more, as the RPC does. */
export const PROFIT_MONTHS_MAX = 240;

/** Calendar months from the month of `from` to the month of `to`, both YYYY-MM-DD. */
export function monthsBetween(from: string, to: string): number {
  return (Number(to.slice(0, 4)) - Number(from.slice(0, 4))) * 12 + Number(to.slice(5, 7)) - Number(from.slice(5, 7));
}

export function textOf(value: unknown): string | null | ToolResult {
  if (value == null) return null;
  if (typeof value !== "string") return fail("validation", "validation");
  const trimmed = value.trim();
  return trimmed === "" ? null : trimmed;
}

const SAFE_MINOR = BigInt(Number.MAX_SAFE_INTEGER);

export function decimalText(value: number | string): string {
  return typeof value === "string" ? value : Object.is(value, -0) ? "0" : value.toString();
}

/** FLOW-1453: a comma or space that is not a thousands separator is refused, never read. */
const DECIMAL_POINT = 'use a decimal point, not a comma; commas or spaces only separate thousands (1,234.50)';

/** An amount in major units, above zero. A misplaced comma or space is refused naming `field`. */
export function minorFromMajor(value: unknown, field: string): bigint | ToolResult {
  const minor = minorFromMajorNonNegative(value, field);
  return minor === 0n ? fail("validation", "validation") : minor;
}

/** As minorFromMajor, zero included; null or absent reads as zero. */
export function minorFromMajorNonNegative(value: unknown, field: string): bigint | ToolResult {
  if (value == null) return 0n;
  if (typeof value !== "number" && typeof value !== "string") return fail("validation", "validation");
  const text = ungroupAmount(decimalText(value));
  if (text === null) return fail("validation", `${field}: ${DECIMAL_POINT}`);
  try {
    const minor = parseDecimalHalfEven(text, 2);
    if (minor < 0n || minor > SAFE_MINOR) return fail("validation", "validation");
    return minor;
  } catch {
    return fail("validation", "validation");
  }
}

export function ppmFromPercent(value: unknown): number | ToolResult {
  if (typeof value !== "number" && typeof value !== "string") return fail("validation", "validation");
  const text = decimalText(value).trim();
  if (text.endsWith(".")) return fail("validation", "validation");
  try {
    const ppm = parseDecimalHalfEven(text, 4);
    if (ppm < 0n || ppm > 1_000_000n) return fail("validation", "validation");
    return Number(ppm);
  } catch {
    return fail("validation", "validation");
  }
}

/** A percent that may be negative (a loan's margin over its index), -100 to 100, up to 4 decimals, in ppm. */
export function signedPpmFromPercent(value: unknown): number | ToolResult {
  if (typeof value !== "number" && typeof value !== "string") return fail("validation", "validation");
  const text = decimalText(value).trim();
  if (!text.startsWith("-")) return ppmFromPercent(text);
  const ppm = ppmFromPercent(text.slice(1));
  return typeof ppm === "number" ? (ppm === 0 ? 0 : -ppm) : ppm;
}

export function scheduleLimitOf(value: unknown, fallback: number): number | ToolResult {
  if (value == null) return fallback;
  if (typeof value !== "number" || !Number.isInteger(value) || value < 1 || value > LOAN_TERM_MONTHS_MAX) {
    return fail("validation", "validation");
  }
  return value;
}

export function majorString(minor: bigint): string {
  const whole = minor / 100n;
  const frac = minor % 100n;
  if (frac === 0n) return whole.toString();
  return `${whole.toString()}.${frac.toString().padStart(2, "0")}`;
}

export function scheduleRowOut(row: LoanScheduleRow) {
  return {
    date: row.dueDate,
    payment: majorString(row.paymentMinor),
    interest: majorString(row.interestMinor),
    escrow: majorString(row.escrowMinor),
    principal: majorString(row.principalMinor),
    balance: majorString(row.balanceMinor),
    payment_minor: Number(row.paymentMinor),
    interest_minor: Number(row.interestMinor),
    escrow_minor: Number(row.escrowMinor),
    principal_minor: Number(row.principalMinor),
    balance_minor: Number(row.balanceMinor),
  };
}

/** A real calendar day as YYYY-MM-DD (2026-02-30 is not one). */
export function isCalendarDate(value: unknown): value is string {
  if (typeof value !== "string" || !DATE.test(value)) return false;
  const time = Date.parse(`${value}T00:00:00Z`);
  return !Number.isNaN(time) && new Date(time).toISOString().slice(0, 10) === value;
}

/** Today in UTC, as YYYY-MM-DD: a demand loan's interest accrues to it. */
export function todayIso(): string {
  return new Date().toISOString().slice(0, 10);
}

export async function companyCurrency(rpc: ToolRpc): Promise<string | ToolResult> {
  const result = await rpc("mcp_company_loan_currency", {});
  if (result.status >= 400 || typeof result.json !== "string") return fail("refused", READ_REFUSED);
  return result.json;
}

/** FLOW-103: a P&L tool's basis argument: cash, invoiced, or null for the company's choice. */
export function basisArgOf(value: unknown): "cash" | "invoiced" | null | ToolResult {
  if (value == null) return null;
  if (value === "cash" || value === "invoiced") return value;
  return fail("validation", "validation");
}

/**
 * FLOW-103: the basis a P&L read counts on. The one the client asked for, else the company's date
 * choice (company_pnl_basis: paid is cash, invoice is invoiced), so the tools count as the app does.
 * Read after the arguments are checked, so a refused call reads nothing.
 */
export async function pnlBasis(rpc: ToolRpc, asked: "cash" | "invoiced" | null): Promise<"cash" | "invoiced" | ToolResult> {
  if (asked != null) return asked;
  const result = await rpc("company_pnl_basis", {});
  if (result.status >= 400 || (result.json !== "cash" && result.json !== "invoiced")) return fail("refused", READ_REFUSED);
  return result.json;
}

export function envelopeOf(json: unknown, refused = WRITE_REFUSED): ToolResult {
  if (json == null || typeof json !== "object" || Array.isArray(json)) return fail("refused", refused);
  const body = json as { ok?: unknown; data?: unknown; error?: { code?: unknown; message?: unknown } };
  if (body.ok === true && body.data != null && typeof body.data === "object") return ok(body.data);
  const code = body.error?.code;
  const message = body.error?.message;
  if (body.ok === false && typeof code === "string" && TOOL_CODES.has(code) && typeof message === "string") {
    return fail(code, message);
  }
  return fail("refused", refused);
}

const CASH_SIDES = ["in", "out", "excluded", "not_in_profit"] as const;

/**
 * FLOW-215: get_cash_lines' and get_project_cash_lines' month and side. A missing or unknown one
 * names the field and what it takes, so a caller can fix the call without the docs.
 */
export function cashLineArgsOf(args: Record<string, unknown>): { month: string; side: string } | ToolResult {
  const month = typeof args.month === "string" && /^\d{4}-\d{2}$/.test(args.month) ? `${args.month}-01` : args.month;
  if (typeof month !== "string" || !isCalendarDate(month)) {
    return fail("validation", "month is required: YYYY-MM, or a YYYY-MM-DD date in that month");
  }
  const side = args.side;
  if (typeof side !== "string" || !(CASH_SIDES as readonly string[]).includes(side)) {
    return fail("validation", `side is required: one of ${CASH_SIDES.join(", ")} (call once per side)`);
  }
  return { month, side };
}

/** A whole number of minor units: a safe integer, or a string of digits. */
function minorIntegerOf(value: unknown, least: bigint): bigint | ToolResult {
  const text = typeof value === "number" && Number.isSafeInteger(value) ? String(value) : value;
  if (typeof text !== "string" || !/^\d+$/.test(text.trim())) return fail("validation", "validation");
  const minor = BigInt(text.trim());
  if (minor < least || minor > SAFE_MINOR) return fail("validation", "validation");
  return minor;
}

const AMOUNT_FIELDS = [["amount", "amount_minor"], ["amount_min", "amount_min_minor"], ["amount_max", "amount_max_minor"]] as const;

/**
 * search_expenses' amount filter (FLOW-211, FLOW-214): the bank amount without its sign, in the
 * line's own currency. amount, amount_min and amount_max are major units (6245.12); amount_minor,
 * amount_min_minor and amount_max_minor are minor units (624512), like the rest of the API. A call
 * uses one kind. hint is set when a major-unit value is a whole number of 100000 or more, which
 * reads like minor units: the tool returns it when nothing matched.
 */
export function amountFilterOf(
  args: Record<string, unknown>,
): { min: bigint | null; max: bigint | null; hint: string | null } | ToolResult {
  const majors = AMOUNT_FIELDS.map(([major]) => args[major]);
  const minors = AMOUNT_FIELDS.map(([, minor]) => args[minor]);
  const usesMajor = majors.some((value) => value != null);
  if (usesMajor && minors.some((value) => value != null)) {
    return fail("validation", "amount: pass amount, amount_min and amount_max (major units) or amount_minor, amount_min_minor and amount_max_minor (minor units), not both");
  }
  const [one, low, high] = usesMajor ? majors : minors;
  if (one != null && (low != null || high != null)) return fail("validation", "validation");
  const exact = (value: unknown) => (usesMajor ? minorFromMajor(value, "amount") : minorIntegerOf(value, 1n));
  const bound = (value: unknown, field: string) =>
    (value == null ? null : usesMajor ? minorFromMajorNonNegative(value, field) : minorIntegerOf(value, 0n));
  const min = one != null ? exact(one) : bound(low, "amount_min");
  if (min != null && typeof min !== "bigint") return min;
  const max = one != null ? min : bound(high, "amount_max");
  if (max != null && typeof max !== "bigint") return max;
  if (min != null && max != null && min > max) return fail("validation", "validation");
  let hint: string | null = null;
  AMOUNT_FIELDS.forEach(([major, minor], index) => {
    const value = majors[index];
    const text = typeof value === "number" || typeof value === "string" ? decimalText(value).trim() : "";
    if (hint == null && /^[1-9]\d{5,}$/.test(text)) {
      hint = `${major} is in major units, so ${text} was read as ${text}.00. If you meant minor units (${text.slice(0, -2)}.${text.slice(-2)}), pass ${minor}: ${text}.`;
    }
  });
  return { min, max, hint };
}

const MATCH_ROW_KEYS = new Set(["date", "amount_minor", "ref"]);

/** match_lines rows as the RPC takes them, or null when any row is malformed. */
export function matchRowsOf(value: unknown): { date: string; amount_minor: number; ref: string | null }[] | null {
  if (!Array.isArray(value) || value.length < 1 || value.length > 500) return null;
  const rows: { date: string; amount_minor: number; ref: string | null }[] = [];
  for (const row of value) {
    if (row == null || typeof row !== "object" || Array.isArray(row)) return null;
    const entry = row as Record<string, unknown>;
    if (Object.keys(entry).some((key) => !MATCH_ROW_KEYS.has(key))) return null;
    const { date, amount_minor: amount, ref = null } = entry;
    if (typeof date !== "string" || !isCalendarDate(date)) return null;
    if (typeof amount !== "number" || !Number.isSafeInteger(amount) || amount === 0 || Math.abs(amount) >= 1e15) return null;
    if (ref != null && (typeof ref !== "string" || ref.length > 200)) return null;
    rows.push({ date, amount_minor: amount, ref: ref as string | null });
  }
  return rows;
}
