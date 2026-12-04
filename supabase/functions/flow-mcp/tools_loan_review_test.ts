// Flow MCP tools tests: a loan's flagged payments confirmed as correct (FLOW-1423). Invented ids only.
import { assertEquals, assertStringIncludes } from "jsr:@std/assert@1";
import { callTool, toolsFor } from "./tools.ts";
import { LOAN, LOAN_TXN, rpcOf } from "./tools_test_support.ts";
import { TOOL_GROUPS } from "./tools_guide_data.ts";

const WRITE = "44444444-4444-4000-8000-000000000045";

Deno.test("confirm_loan_review calls mcp_confirm_loan_split_review, and undo takes loan_review", async () => {
  const data = { loan_id: LOAN, confirmed: 1, left: 1, transaction_ids: [LOAN_TXN], undo_kind: "loan_review", id: WRITE };
  const { calls, rpc } = rpcOf(() => ({ status: 200, json: { ok: true, data } }));
  const confirmed = await callTool("confirm_loan_review", { idempotency_key: "lr-1", loan_id: LOAN.toUpperCase() }, ["write"], rpc);
  assertEquals(confirmed.isError, false);
  assertEquals(confirmed.structuredContent, { ok: true, data });
  const undo = await callTool("undo", { idempotency_key: "lr-2", kind: "loan_review", id: WRITE }, ["write"], rpc);
  assertEquals(undo.isError, false);
  assertEquals(calls, [
    { name: "mcp_confirm_loan_split_review", body: { p_idempotency_key: "lr-1", p_loan_id: LOAN } },
    { name: "mcp_undo", body: { p_idempotency_key: "lr-2", p_kind: "loan_review", p_id: WRITE } },
  ]);
});

Deno.test("confirm_loan_review refuses a bad argument before any call", async () => {
  const { calls, rpc } = rpcOf(() => ({ status: 200, json: { ok: true, data: {} } }));
  for (
    const input of [
      { loan_id: LOAN },
      { idempotency_key: "", loan_id: LOAN },
      { idempotency_key: "k".repeat(129), loan_id: LOAN },
      { idempotency_key: "k" },
      { idempotency_key: "k", loan_id: "not-a-uuid" },
      { idempotency_key: "k", loan_id: LOAN, transaction_id: LOAN_TXN },
    ]
  ) {
    const result = await callTool("confirm_loan_review", input, ["write"], rpc);
    assertEquals(result.isError, true, JSON.stringify(input));
    if (!result.structuredContent.ok) assertEquals(result.structuredContent.error.code, "validation");
  }
  assertEquals(calls.length, 0);
});

Deno.test("confirm_loan_review passes a refusal through and needs write scope", async () => {
  const closed = await callTool("confirm_loan_review", { idempotency_key: "lr-3", loan_id: LOAN }, ["write"], () =>
    Promise.resolve({ status: 200, json: { ok: false, error: { code: "refused", message: "the books are closed through 2026-09-30" } } }));
  assertEquals(closed.isError, true);
  if (!closed.structuredContent.ok) assertEquals(closed.structuredContent.error.message, "the books are closed through 2026-09-30");
  const missing = await callTool("confirm_loan_review", { idempotency_key: "lr-4", loan_id: LOAN }, ["write"], () =>
    Promise.resolve({ status: 200, json: { ok: false, error: { code: "not_found", message: "not found" } } }));
  assertEquals(missing.isError, true);
  if (!missing.structuredContent.ok) assertEquals(missing.structuredContent.error.code, "not_found");
  const failed = await callTool("confirm_loan_review", { idempotency_key: "lr-5", loan_id: LOAN }, ["write"], () =>
    Promise.resolve({ status: 500, json: null }));
  assertEquals(failed.isError, true);
  if (!failed.structuredContent.ok) assertEquals(failed.structuredContent.error.message, "The write was refused.");
  const { calls, rpc } = rpcOf(() => ({ status: 200, json: { ok: true, data: {} } }));
  const readOnly = await callTool("confirm_loan_review", { idempotency_key: "lr-6", loan_id: LOAN }, ["read"], rpc);
  assertEquals(readOnly.isError, true);
  if (!readOnly.structuredContent.ok) assertEquals(readOnly.structuredContent.error.code, "forbidden");
  assertEquals(calls.length, 0);
});

Deno.test("the spec names the confirm and its undo, and the guide puts the write with the loans", () => {
  const write = toolsFor(["write"]).find((tool) => tool.name === "confirm_loan_review");
  assertEquals(write?.annotations, { readOnlyHint: false, destructiveHint: true, idempotentHint: true });
  assertEquals(Object.keys(write?.inputSchema.properties ?? {}), ["idempotency_key", "loan_id"]);
  for (const words of ["flagged_parts", "left", "loan_review", "books are closed"]) assertStringIncludes(write?.description ?? "", words);
  const undo = toolsFor(["write"]).find((tool) => tool.name === "undo");
  assertEquals((undo?.inputSchema.properties as { kind: { enum: string[] } }).kind.enum.includes("loan_review"), true);
  assertEquals(TOOL_GROUPS.find((group) => group.id === "loans")?.tools.includes("confirm_loan_review"), true);
});
