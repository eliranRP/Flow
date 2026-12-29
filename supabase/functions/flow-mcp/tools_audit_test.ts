// Flow MCP tests: the audit trail tools (FLOW-1383, decision 0272) map their arguments to the RPCs,
// refuse bad arguments before any read, and pass the database's answers through.
import { assertEquals } from "jsr:@std/assert@1";
import { callTool } from "./tools.ts";
import { rpcOf } from "./tools_test_support.ts";
import type { ToolResult } from "./tools_args.ts";

const okOf = (r: ToolResult) => r.structuredContent.ok;
const errorOf = (r: ToolResult) => r.structuredContent.ok ? null : r.structuredContent.error;
const dataOf = (r: ToolResult) => r.structuredContent.ok ? r.structuredContent.data : null;

const ENTRY_ID = "11111111-1111-4111-8111-111111111111";

Deno.test("get_audit_log maps its filters, defaults the page, and refuses a bad filter before any read", async () => {
  const { calls, rpc } = rpcOf(() => ({ status: 200, json: { entries: [], has_more: false, limit: 50, offset: 0 } }));
  const result = await callTool("get_audit_log", { entity: "transactions", entity_id: ENTRY_ID.toUpperCase(), actor_kind: "system", from: "2026-01-01", to: "2026-01-31" }, ["read"], rpc);
  assertEquals(okOf(result), true);
  assertEquals(calls.at(-1), {
    name: "mcp_audit_log",
    body: {
      p_entity: "transactions",
      p_entity_id: ENTRY_ID,
      p_actor_kind: "system",
      p_action: null,
      p_from: "2026-01-01",
      p_to: "2026-01-31",
      p_limit: 50,
      p_offset: 0,
    },
  });
  const before = calls.length;
  for (
    const bad of [
      { actor_kind: "robot" },
      { action: "upsert" },
      { from: "2026-02-30" },
      { from: "2026-02-01", to: "2026-01-01" },
      { limit: 500 },
      { entity: "DROP TABLE" },
      { unknown: true },
    ]
  ) {
    assertEquals(okOf(await callTool("get_audit_log", bad, ["read"], rpc)), false, JSON.stringify(bad));
  }
  assertEquals(calls.length, before);
});

Deno.test("get_record_history: null from the database is not_found; a shapeless answer is refused", async () => {
  let answer: unknown = null;
  const { calls, rpc } = rpcOf(() => ({ status: 200, json: answer }));
  const missing = await callTool("get_record_history", { transaction_id: ENTRY_ID }, ["read"], rpc);
  assertEquals(okOf(missing), false);
  assertEquals(errorOf(missing)?.code, "not_found");
  assertEquals(calls.at(-1), { name: "mcp_record_history", body: { p_transaction_id: ENTRY_ID, p_limit: 200 } });
  answer = { transaction_id: ENTRY_ID, entries: [{ id: 1 }], truncated: false };
  assertEquals(okOf(await callTool("get_record_history", { transaction_id: ENTRY_ID, limit: 10 }, ["read"], rpc)), true);
  answer = { nope: true };
  assertEquals(okOf(await callTool("get_record_history", { transaction_id: ENTRY_ID }, ["read"], rpc)), false);
  assertEquals(okOf(await callTool("get_record_history", { transaction_id: "not-a-uuid" }, ["read"], rpc)), false);
});

Deno.test("verify_audit_trail takes no arguments and passes the verdict through", async () => {
  const { calls, rpc } = rpcOf(() => ({ status: 200, json: { ok: false, checked: 3, first_bad_seq: 4, first_bad_id: 9, unsealed: 0 } }));
  const result = await callTool("verify_audit_trail", {}, ["read"], rpc);
  assertEquals(okOf(result), true);
  assertEquals((dataOf(result) as { first_bad_seq: number }).first_bad_seq, 4);
  assertEquals(calls.at(-1), { name: "mcp_verify_audit_trail", body: {} });
  assertEquals(okOf(await callTool("verify_audit_trail", { company_id: ENTRY_ID }, ["read"], rpc)), false);
});

Deno.test("get_changes_after_close pages", async () => {
  const { calls, rpc } = rpcOf(() => ({ status: 200, json: { books_closed_through: null, entries: [], has_more: false } }));
  assertEquals(okOf(await callTool("get_changes_after_close", { limit: 10, offset: 20 }, ["read"], rpc)), true);
  assertEquals(calls.at(-1), { name: "mcp_changes_after_close", body: { p_limit: 10, p_offset: 20 } });
});

Deno.test("reverse_journal_entry is a write: maps its arguments, needs a write scope, and passes a refusal through", async () => {
  const { calls, rpc } = rpcOf(() => ({
    status: 200,
    json: { ok: false, error: { code: "refused", message: "the entry is already reversed" } },
  }));
  const refused = await callTool(
    "reverse_journal_entry",
    { idempotency_key: "rev-1", journal_entry_id: ENTRY_ID, date: "2026-02-01", reason: "Example wrong property" },
    ["write"],
    rpc,
  );
  assertEquals(okOf(refused), false);
  assertEquals(errorOf(refused)?.message, "the entry is already reversed");
  assertEquals(calls.at(-1), {
    name: "mcp_reverse_journal_entry",
    body: { p_idempotency_key: "rev-1", p_journal_entry_id: ENTRY_ID, p_doc_date: "2026-02-01", p_reason: "Example wrong property" },
  });
  const before = calls.length;
  assertEquals(okOf(await callTool("reverse_journal_entry", { idempotency_key: "rev-2", journal_entry_id: ENTRY_ID }, ["read"], rpc)), false);
  assertEquals(okOf(await callTool("reverse_journal_entry", { journal_entry_id: ENTRY_ID }, ["write"], rpc)), false);
  assertEquals(okOf(await callTool("reverse_journal_entry", { idempotency_key: "rev-3", journal_entry_id: ENTRY_ID, date: "2026-13-01" }, ["write"], rpc)), false);
  assertEquals(calls.length, before);
});

Deno.test("set_books_closed_through passes the reason of a reopen", async () => {
  const { calls, rpc } = rpcOf(() => ({ status: 200, json: { ok: true, data: { books_closed_through: null, previous: "2026-01-31", reason: "Example late fee", undo_kind: "books_closed" } } }));
  await callTool("set_books_closed_through", { idempotency_key: "bc-r", date: null, reason: "Example late fee" }, ["write"], rpc);
  assertEquals(calls.at(-1), {
    name: "mcp_set_books_closed_through",
    body: { p_idempotency_key: "bc-r", p_date: null, p_reason: "Example late fee" },
  });
  const before = calls.length;
  assertEquals(okOf(await callTool("set_books_closed_through", { idempotency_key: "bc-s", date: null, reason: "no" }, ["write"], rpc)), false);
  assertEquals(calls.length, before);
});

Deno.test("FLOW-1396: get_record_history reaches the newest entries; newest_first and offset go only when given", async () => {
  const { calls, rpc } = rpcOf(() => ({ status: 200, json: { transaction_id: ENTRY_ID, entries: [], truncated: false } }));
  assertEquals(okOf(await callTool("get_record_history", { transaction_id: ENTRY_ID }, ["read"], rpc)), true);
  assertEquals(calls.at(-1), { name: "mcp_record_history", body: { p_transaction_id: ENTRY_ID, p_limit: 200 } });
  assertEquals(okOf(await callTool("get_record_history", { transaction_id: ENTRY_ID, limit: 20, newest_first: true, offset: 20 }, ["read"], rpc)), true);
  assertEquals(calls.at(-1), { name: "mcp_record_history", body: { p_transaction_id: ENTRY_ID, p_limit: 20, p_newest_first: true, p_offset: 20 } });
  assertEquals(okOf(await callTool("get_record_history", { transaction_id: ENTRY_ID, limit: 1000, offset: 0 }, ["read"], rpc)), true);
  assertEquals(calls.at(-1), { name: "mcp_record_history", body: { p_transaction_id: ENTRY_ID, p_limit: 1000, p_offset: 0 } });
  const before = calls.length;
  for (const bad of [{ newest_first: "yes" }, { offset: -1 }, { limit: 1001 }]) {
    assertEquals(okOf(await callTool("get_record_history", { transaction_id: ENTRY_ID, ...bad }, ["read"], rpc)), false, JSON.stringify(bad));
  }
  assertEquals(calls.length, before);
});
