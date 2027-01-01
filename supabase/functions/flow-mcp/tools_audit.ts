// MCP tools: the audit trail (FLOW-1383, decision 0272). get_audit_log lists what changed, by whom and
// from which value to which (mcp_audit_log); get_record_history is one line's whole history
// (mcp_record_history); verify_audit_trail recomputes the hash chain (mcp_verify_audit_trail);
// get_changes_after_close lists the writes into a closed period and every move of the closed date
// (mcp_changes_after_close). reverse_journal_entry posts a posted journal entry's legs with the
// opposite sign on an open date (mcp_reverse_journal_entry). Any member reads; owner or editor reverses.
import { z } from "zod";
import { envelopeOf, fail, isCalendarDate, ok, READ_REFUSED, type ToolResult, type ToolRpc, UUID, WRITE_REFUSED } from "./tools_args.ts";

export const AUDIT_READS = [
  "get_audit_log",
  "get_record_history",
  "verify_audit_trail",
  "get_changes_after_close",
] as const;
export const AUDIT_WRITES = ["reverse_journal_entry"] as const;

/** Merged into LEDGER_ALLOWED (tools_ledger.ts): the argument allow-list of each audit tool. */
export const AUDIT_ALLOWED: Record<string, Set<string>> = {
  get_audit_log: new Set(["entity", "entity_id", "actor_kind", "action", "from", "to", "limit", "offset"]),
  get_record_history: new Set(["transaction_id", "limit", "newest_first", "offset"]),
  verify_audit_trail: new Set([]),
  get_changes_after_close: new Set(["limit", "offset"]),
  reverse_journal_entry: new Set(["idempotency_key", "journal_entry_id", "date", "reason"]),
};

const ID = z.string().regex(UUID).transform((id) => id.toLowerCase());
const DAY = z.string().refine(isCalendarDate);

const logSchema = z.object({
  entity: z.string().regex(/^[a-z_]{1,64}$/).nullish(),
  entity_id: ID.nullish(),
  actor_kind: z.enum(["user", "mcp", "system"]).nullish(),
  action: z.enum(["insert", "update", "delete"]).nullish(),
  from: DAY.nullish(),
  to: DAY.nullish(),
  limit: z.number().int().min(1).max(200).nullish(),
  offset: z.number().int().min(0).max(1_000_000).nullish(),
}).strict();

const historySchema = z.object({
  transaction_id: ID,
  limit: z.number().int().min(1).max(1000).nullish(),
  newest_first: z.boolean().nullish(),
  offset: z.number().int().min(0).max(1_000_000).nullish(),
}).strict();

const pageSchema = z.object({
  limit: z.number().int().min(1).max(200).nullish(),
  offset: z.number().int().min(0).max(1_000_000).nullish(),
}).strict();

const reverseSchema = z.object({
  idempotency_key: z.string().min(1).max(128),
  journal_entry_id: ID,
  date: DAY.nullish(),
  reason: z.string().trim().min(1).max(200).nullish(),
}).strict();

function isObject(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

export async function auditRead(
  name: typeof AUDIT_READS[number],
  args: Record<string, unknown>,
  rpc: ToolRpc,
): Promise<ToolResult> {
  if (name === "get_audit_log") {
    const p = logSchema.safeParse(args);
    if (!p.success) return fail("validation", "validation");
    if (p.data.from != null && p.data.to != null && p.data.from > p.data.to) return fail("validation", "from is after to");
    const result = await rpc("mcp_audit_log", {
      p_entity: p.data.entity ?? null,
      p_entity_id: p.data.entity_id ?? null,
      p_actor_kind: p.data.actor_kind ?? null,
      p_action: p.data.action ?? null,
      p_from: p.data.from ?? null,
      p_to: p.data.to ?? null,
      p_limit: p.data.limit ?? 50,
      p_offset: p.data.offset ?? 0,
    });
    if (result.status >= 400 || !isObject(result.json) || !Array.isArray(result.json.entries)) return fail("refused", READ_REFUSED);
    return ok(result.json);
  }
  if (name === "get_record_history") {
    const p = historySchema.safeParse(args);
    if (!p.success) return fail("validation", "validation");
    // FLOW-1396: newest_first and offset go to the database only when given.
    const body: Record<string, unknown> = { p_transaction_id: p.data.transaction_id, p_limit: p.data.limit ?? 200 };
    if (p.data.newest_first != null) body.p_newest_first = p.data.newest_first;
    if (p.data.offset != null) body.p_offset = p.data.offset;
    const result = await rpc("mcp_record_history", body);
    if (result.status >= 400) return fail("refused", READ_REFUSED);
    if (result.json == null) return fail("not_found", "transaction not found");
    if (!isObject(result.json) || !Array.isArray(result.json.entries)) return fail("refused", READ_REFUSED);
    // FLOW-1452: transaction_id is the argument, and sealed is chain_seq not null (the sealer sets both).
    const { transaction_id: _id, ...history } = result.json;
    const entries = (result.json.entries as Record<string, unknown>[]).map(({ sealed: _sealed, ...entry }) => entry);
    return ok({ ...history, entries });
  }
  if (name === "verify_audit_trail") {
    if (Object.keys(args).length > 0) return fail("validation", "validation");
    const result = await rpc("mcp_verify_audit_trail", {});
    if (result.status >= 400 || !isObject(result.json) || typeof result.json.ok !== "boolean") return fail("refused", READ_REFUSED);
    return ok(result.json);
  }
  const p = pageSchema.safeParse(args);
  if (!p.success) return fail("validation", "validation");
  const result = await rpc("mcp_changes_after_close", { p_limit: p.data.limit ?? 50, p_offset: p.data.offset ?? 0 });
  if (result.status >= 400 || !isObject(result.json) || !Array.isArray(result.json.entries)) return fail("refused", READ_REFUSED);
  return ok(result.json);
}

export async function auditWrite(
  _name: typeof AUDIT_WRITES[number],
  args: Record<string, unknown>,
  rpc: ToolRpc,
): Promise<ToolResult> {
  const p = reverseSchema.safeParse(args);
  if (!p.success) return fail("validation", "validation");
  const result = await rpc("mcp_reverse_journal_entry", {
    p_idempotency_key: p.data.idempotency_key,
    p_journal_entry_id: p.data.journal_entry_id,
    p_doc_date: p.data.date ?? null,
    p_reason: p.data.reason ?? null,
  });
  if (result.status >= 400) return fail("refused", WRITE_REFUSED);
  return envelopeOf(result.json);
}
