// MCP tools: bank reconciliation (FLOW-1387, decision 0276). start_reconciliation,
// clear_reconciliation_lines and set_reconciliation (finish, reopen, delete) write (owner or editor,
// idempotency key, undo); list_reconciliations and get_reconciliation read (any member).
import { z } from "zod";
import { envelopeOf, fail, isCalendarDate, ok, READ_REFUSED, type ToolResult, type ToolRpc, UUID, WRITE_REFUSED } from "./tools_args.ts";

export const RECONCILE_READS = ["list_reconciliations", "get_reconciliation"] as const;
export const RECONCILE_WRITES = ["start_reconciliation", "clear_reconciliation_lines", "set_reconciliation"] as const;

export const RECONCILE_ALLOWED: Record<string, Set<string>> = {
  list_reconciliations: new Set(["bank_account_id"]),
  get_reconciliation: new Set(["reconciliation_id", "limit", "offset", "uncleared_only"]),
  start_reconciliation: new Set(["idempotency_key", "bank_account_id", "statement_date", "ending_balance_minor", "opening_balance_minor", "clear_all"]),
  clear_reconciliation_lines: new Set(["idempotency_key", "reconciliation_id", "transaction_ids", "cleared"]),
  set_reconciliation: new Set(["idempotency_key", "reconciliation_id", "action", "reason"]),
};

const KEY = z.string().min(1).max(128);
const ID = z.string().regex(UUID).transform((id) => id.toLowerCase());
const ACCOUNT = z.string().min(1).max(200);
const SIGNED = z.number().int().min(-Number.MAX_SAFE_INTEGER).max(Number.MAX_SAFE_INTEGER);

const getSchema = z.object({
  reconciliation_id: ID,
  limit: z.number().int().min(1).max(2000).nullish(),
  offset: z.number().int().min(0).max(1_000_000).nullish(),
  uncleared_only: z.boolean().nullish(),
}).strict();
const startSchema = z.object({
  idempotency_key: KEY,
  bank_account_id: ACCOUNT,
  statement_date: z.string().refine(isCalendarDate, "a date, YYYY-MM-DD"),
  ending_balance_minor: SIGNED,
  opening_balance_minor: SIGNED.nullish(),
  clear_all: z.boolean().nullish(),
}).strict();
const clearSchema = z.object({
  idempotency_key: KEY,
  reconciliation_id: ID,
  transaction_ids: z.array(ID).min(1).max(500),
  cleared: z.boolean(),
}).strict();
const setSchema = z.object({
  idempotency_key: KEY,
  reconciliation_id: ID,
  action: z.enum(["finish", "reopen", "delete"]),
  reason: z.string().trim().min(3).max(200).nullish(),
}).strict().refine((b) => (b.action === "reopen") === (b.reason != null), "reason: required to reopen, and only then");

/**
 * FLOW-1452: under uncleared_only every line's cleared is false, and a later page (offset above 0) repeats
 * the header of offset 0. A later page keeps the id, status and any changed_since, which another write or a
 * bank sync can move between two pages.
 */
function reconciliationAnswer(
  answer: Record<string, unknown>,
  offset: number,
  unclearedOnly: boolean,
): Record<string, unknown> {
  const lines = unclearedOnly
    ? (answer.lines as Record<string, unknown>[]).map(({ cleared: _cleared, ...line }) => line)
    : answer.lines;
  if (offset === 0) return { ...answer, lines };
  const { reconciliation_id, status, changed_since, lines_truncated } = answer;
  const changed = Array.isArray(changed_since) && changed_since.length > 0 ? { changed_since } : {};
  return { reconciliation_id, status, ...changed, lines, lines_truncated };
}

function problem(error: z.ZodError): ToolResult {
  const issue = error.issues[0];
  const field = issue?.path.join(".");
  return fail("validation", field ? `${field}: ${issue.message}` : issue?.message ?? "validation");
}

function isObject(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

export async function reconcileRead(
  name: typeof RECONCILE_READS[number],
  args: Record<string, unknown>,
  rpc: ToolRpc,
): Promise<ToolResult> {
  if (name === "list_reconciliations") {
    const p = z.object({ bank_account_id: ACCOUNT.nullish() }).strict().safeParse(args);
    if (!p.success) return problem(p.error);
    const result = await rpc("mcp_list_reconciliations", { p_bank_account_id: p.data.bank_account_id ?? null });
    if (result.status >= 400 || !isObject(result.json) || !Array.isArray(result.json.reconciliations)) return fail("refused", READ_REFUSED);
    return ok(result.json);
  }
  const p = getSchema.safeParse(args);
  if (!p.success) return problem(p.error);
  // FLOW-1396: the paging arguments go to the database only when given, so a plain call is the call it always was.
  const body: Record<string, unknown> = { p_reconciliation_id: p.data.reconciliation_id };
  if (p.data.limit != null) body.p_limit = p.data.limit;
  if (p.data.offset != null) body.p_offset = p.data.offset;
  if (p.data.uncleared_only != null) body.p_uncleared_only = p.data.uncleared_only;
  const result = await rpc("mcp_get_reconciliation", body);
  if (result.status >= 400) return fail("refused", READ_REFUSED);
  if (result.json == null) return fail("not_found", "reconciliation not found");
  if (!isObject(result.json) || !Array.isArray(result.json.lines)) return fail("refused", READ_REFUSED);
  return ok(reconciliationAnswer(result.json, p.data.offset ?? 0, p.data.uncleared_only === true));
}

export async function reconcileWrite(
  name: typeof RECONCILE_WRITES[number],
  args: Record<string, unknown>,
  rpc: ToolRpc,
): Promise<ToolResult> {
  let rpcName: string;
  let body: Record<string, unknown>;
  if (name === "start_reconciliation") {
    const p = startSchema.safeParse(args);
    if (!p.success) return problem(p.error);
    rpcName = "mcp_start_reconciliation";
    body = {
      p_idempotency_key: p.data.idempotency_key,
      p_bank_account_id: p.data.bank_account_id,
      p_statement_date: p.data.statement_date,
      p_ending_balance_minor: p.data.ending_balance_minor,
      p_opening_balance_minor: p.data.opening_balance_minor ?? null,
      p_clear_all: p.data.clear_all ?? true,
    };
  } else if (name === "clear_reconciliation_lines") {
    const p = clearSchema.safeParse(args);
    if (!p.success) return problem(p.error);
    rpcName = "mcp_clear_reconciliation_lines";
    body = {
      p_idempotency_key: p.data.idempotency_key,
      p_reconciliation_id: p.data.reconciliation_id,
      p_transaction_ids: p.data.transaction_ids,
      p_cleared: p.data.cleared,
    };
  } else {
    const p = setSchema.safeParse(args);
    if (!p.success) return problem(p.error);
    rpcName = "mcp_set_reconciliation";
    body = {
      p_idempotency_key: p.data.idempotency_key,
      p_reconciliation_id: p.data.reconciliation_id,
      p_action: p.data.action,
      p_reason: p.data.reason ?? null,
    };
  }
  const result = await rpc(rpcName, body);
  if (result.status >= 400) return fail("refused", WRITE_REFUSED);
  return envelopeOf(result.json);
}
