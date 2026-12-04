// Flow MCP tools tests: a project's "לא רלוונטי" marks (FLOW-1422). Invented ids only.
import { assertEquals, assertStringIncludes } from "jsr:@std/assert@1";
import { callTool, toolsFor } from "./tools.ts";
import { PROJECT, rpcOf } from "./tools_test_support.ts";
import { TOOL_GROUPS } from "./tools_guide_data.ts";

const WRITE = "44444444-4444-4000-8000-000000000044";

Deno.test("set_project_not_relevant calls mcp_set_project_not_relevant, and undo takes project_not_relevant", async () => {
  const data = { project_id: PROJECT, kind: "arv", marked: true, prior: false, not_relevant: ["arv"], undo_kind: "project_not_relevant", id: WRITE };
  const { calls, rpc } = rpcOf(() => ({ status: 200, json: { ok: true, data } }));
  const marked = await callTool("set_project_not_relevant", { idempotency_key: "nr-1", project_id: PROJECT.toUpperCase(), kind: "arv", marked: true }, ["write"], rpc);
  assertEquals(marked.isError, false);
  assertEquals(marked.structuredContent, { ok: true, data });
  const undo = await callTool("undo", { idempotency_key: "nr-2", kind: "project_not_relevant", id: WRITE }, ["write"], rpc);
  assertEquals(undo.isError, false);
  assertEquals(calls, [
    { name: "mcp_set_project_not_relevant", body: { p_idempotency_key: "nr-1", p_project_id: PROJECT, p_kind: "arv", p_marked: true } },
    { name: "mcp_undo", body: { p_idempotency_key: "nr-2", p_kind: "project_not_relevant", p_id: WRITE } },
  ]);
});

Deno.test("set_project_not_relevant refuses a bad argument before any call", async () => {
  const { calls, rpc } = rpcOf(() => ({ status: 200, json: { ok: true, data: {} } }));
  for (
    const input of [
      { project_id: PROJECT, kind: "arv", marked: true },
      { idempotency_key: "", project_id: PROJECT, kind: "arv", marked: true },
      { idempotency_key: "k", project_id: "not-a-uuid", kind: "arv", marked: true },
      { idempotency_key: "k", project_id: PROJECT, kind: "land", marked: true },
      { idempotency_key: "k", project_id: PROJECT, kind: "budget" },
      { idempotency_key: "k", project_id: PROJECT, kind: "budget", marked: "yes" },
      { idempotency_key: "k", project_id: PROJECT, kind: "budget", marked: false, company_id: PROJECT },
    ]
  ) {
    const result = await callTool("set_project_not_relevant", input, ["write"], rpc);
    assertEquals(result.isError, true, JSON.stringify(input));
    if (!result.structuredContent.ok) assertEquals(result.structuredContent.error.code, "validation");
  }
  assertEquals(calls.length, 0);
});

Deno.test("set_project_not_relevant passes a refusal through and needs write scope", async () => {
  const missing = await callTool("set_project_not_relevant", { idempotency_key: "nr-3", project_id: PROJECT, kind: "budget", marked: true }, ["write"], () =>
    Promise.resolve({ status: 200, json: { ok: false, error: { code: "not_found", message: "project not found" } } }));
  assertEquals(missing.isError, true);
  if (!missing.structuredContent.ok) assertEquals(missing.structuredContent.error.code, "not_found");
  const failed = await callTool("set_project_not_relevant", { idempotency_key: "nr-4", project_id: PROJECT, kind: "budget", marked: true }, ["write"], () =>
    Promise.resolve({ status: 500, json: null }));
  assertEquals(failed.isError, true);
  if (!failed.structuredContent.ok) assertEquals(failed.structuredContent.error.message, "The write was refused.");
  const { calls, rpc } = rpcOf(() => ({ status: 200, json: { ok: true, data: {} } }));
  const readOnly = await callTool("set_project_not_relevant", { idempotency_key: "nr-5", project_id: PROJECT, kind: "budget", marked: true }, ["read"], rpc);
  assertEquals(readOnly.isError, true);
  if (!readOnly.structuredContent.ok) assertEquals(readOnly.structuredContent.error.code, "forbidden");
  assertEquals(calls.length, 0);
});

Deno.test("the specs name the marks, and the guide puts the write with the projects", () => {
  const write = toolsFor(["write"]).find((tool) => tool.name === "set_project_not_relevant");
  assertEquals(write?.annotations, { readOnlyHint: false, destructiveHint: true, idempotentHint: true });
  assertEquals(Object.keys(write?.inputSchema.properties ?? {}), ["idempotency_key", "project_id", "kind", "marked"]);
  for (const words of ["arv", "budget", "project_not_relevant", "not_relevant"]) assertStringIncludes(write?.description ?? "", words);
  const read = toolsFor(["read"]).find((tool) => tool.name === "get_project");
  assertStringIncludes(read?.description ?? "", "not_relevant");
  assertEquals(TOOL_GROUPS.find((group) => group.id === "projects")?.tools.includes("set_project_not_relevant"), true);
});
