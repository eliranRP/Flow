// Flow MCP tests: the bank reconciliation tools (FLOW-1387, decision 0276) map their arguments and
// refuse bad ones before any call.
import { assertEquals } from "jsr:@std/assert@1";
import { callTool } from "./tools.ts";
import type { ToolResult } from "./tools_args.ts";
import { rpcOf } from "./tools_test_support.ts";

const okOf = (r: ToolResult) => r.structuredContent.ok;
const errorOf = (r: ToolResult) => r.structuredContent.ok ? null : r.structuredContent.error;
const REC = "55555555-5555-4555-8555-555555555555";
const LINE = "66666666-6666-4666-8666-666666666666";

Deno.test("start_reconciliation maps its arguments; clear_all defaults to true", async () => {
  const { calls, rpc } = rpcOf(() => ({ status: 200, json: { ok: true, data: {} } }));
  await callTool("start_reconciliation", { idempotency_key: "r-1", bank_account_id: "acct-1", statement_date: "2026-03-31", ending_balance_minor: -500 }, ["write"], rpc);
  assertEquals(calls.at(-1), {
    name: "mcp_start_reconciliation",
    body: { p_idempotency_key: "r-1", p_bank_account_id: "acct-1", p_statement_date: "2026-03-31", p_ending_balance_minor: -500, p_opening_balance_minor: null, p_clear_all: true },
  });
});

Deno.test("clear_reconciliation_lines and set_reconciliation map their arguments", async () => {
  const { calls, rpc } = rpcOf(() => ({ status: 200, json: { ok: true, data: {} } }));
  await callTool("clear_reconciliation_lines", { idempotency_key: "r-2", reconciliation_id: REC, transaction_ids: [LINE.toUpperCase()], cleared: false }, ["write"], rpc);
  assertEquals(calls.at(-1), { name: "mcp_clear_reconciliation_lines", body: { p_idempotency_key: "r-2", p_reconciliation_id: REC, p_transaction_ids: [LINE], p_cleared: false } });
  await callTool("set_reconciliation", { idempotency_key: "r-3", reconciliation_id: REC, action: "reopen", reason: "Example bank corrected a fee" }, ["write"], rpc);
  assertEquals(calls.at(-1), { name: "mcp_set_reconciliation", body: { p_idempotency_key: "r-3", p_reconciliation_id: REC, p_action: "reopen", p_reason: "Example bank corrected a fee" } });
});

Deno.test("bad arguments are refused before any call", async () => {
  const { calls, rpc } = rpcOf(() => ({ status: 200, json: { ok: true, data: {} } }));
  for (
    const [name, args] of [
      ["start_reconciliation", { idempotency_key: "r-4", bank_account_id: "acct-1", statement_date: "2026-02-30", ending_balance_minor: 0 }],
      ["start_reconciliation", { idempotency_key: "r-5", bank_account_id: "acct-1", statement_date: "2026-03-31", ending_balance_minor: 1.5 }],
      ["clear_reconciliation_lines", { idempotency_key: "r-6", reconciliation_id: REC, transaction_ids: [], cleared: true }],
      ["set_reconciliation", { idempotency_key: "r-7", reconciliation_id: REC, action: "reopen" }],
      ["set_reconciliation", { idempotency_key: "r-8", reconciliation_id: REC, action: "finish", reason: "Example" }],
      ["set_reconciliation", { idempotency_key: "r-9", reconciliation_id: REC, action: "approve" }],
    ] as const
  ) {
    assertEquals(errorOf(await callTool(name, args as Record<string, unknown>, ["write"], rpc))?.code, "validation", JSON.stringify(args));
  }
  assertEquals(calls.length, 0);
});

Deno.test("get_reconciliation: null is not_found", async () => {
  const { rpc } = rpcOf(() => ({ status: 200, json: null }));
  assertEquals(errorOf(await callTool("get_reconciliation", { reconciliation_id: REC }, ["read"], rpc))?.code, "not_found");
  assertEquals(okOf(await callTool("list_reconciliations", { bank_account_id: "acct-1" }, ["read"], rpc)), false);
});

Deno.test("FLOW-1396: get_reconciliation sends its paging arguments only when given, and refuses bad ones", async () => {
  const { calls, rpc } = rpcOf(() => ({ status: 200, json: { reconciliation_id: REC, lines: [], lines_truncated: false } }));
  assertEquals(okOf(await callTool("get_reconciliation", { reconciliation_id: REC.toUpperCase() }, ["read"], rpc)), true);
  assertEquals(calls.at(-1), { name: "mcp_get_reconciliation", body: { p_reconciliation_id: REC } });
  assertEquals(okOf(await callTool("get_reconciliation", { reconciliation_id: REC, limit: 100, offset: 200, uncleared_only: true }, ["read"], rpc)), true);
  assertEquals(calls.at(-1), { name: "mcp_get_reconciliation", body: { p_reconciliation_id: REC, p_limit: 100, p_offset: 200, p_uncleared_only: true } });
  assertEquals(okOf(await callTool("get_reconciliation", { reconciliation_id: REC, limit: 2000, offset: 0 }, ["read"], rpc)), true);
  assertEquals(calls.at(-1), { name: "mcp_get_reconciliation", body: { p_reconciliation_id: REC, p_limit: 2000, p_offset: 0 } });
  const before = calls.length;
  for (const bad of [{ limit: 0 }, { limit: 2001 }, { offset: -1 }, { uncleared_only: "yes" }, { unknown: 1 }]) {
    assertEquals(errorOf(await callTool("get_reconciliation", { reconciliation_id: REC, ...bad }, ["read"], rpc))?.code, "validation", JSON.stringify(bad));
  }
  assertEquals(calls.length, before);
});
