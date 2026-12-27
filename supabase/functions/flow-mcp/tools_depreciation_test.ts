// Flow MCP tests: the fixed asset tools (FLOW-1385, decision 0274) map their arguments to the RPCs,
// refuse bad arguments before any call, and pass the database's answers through.
import { assertEquals } from "jsr:@std/assert@1";
import { callTool } from "./tools.ts";
import type { ToolResult } from "./tools_args.ts";
import { rpcOf } from "./tools_test_support.ts";

const okOf = (r: ToolResult) => r.structuredContent.ok;
const errorOf = (r: ToolResult) => r.structuredContent.ok ? null : r.structuredContent.error;
const ASSET = "22222222-2222-4222-8222-222222222222";
const PROJECT = "33333333-3333-4333-8333-333333333333";

Deno.test("create_fixed_asset maps its arguments with their defaults", async () => {
  const { calls, rpc } = rpcOf(() => ({ status: 200, json: { ok: true, data: { asset_id: ASSET, undo_kind: "fixed_asset_create" } } }));
  const result = await callTool("create_fixed_asset", {
    idempotency_key: "fa-1",
    name: "Example Maple House building",
    asset_class: "residential_rental",
    placed_in_service: "2025-01-15",
    cost_basis_minor: 30000000,
    land_minor: 5000000,
    project_id: PROJECT.toUpperCase(),
  }, ["write"], rpc);
  assertEquals(okOf(result), true);
  assertEquals(calls.at(-1), {
    name: "mcp_create_fixed_asset",
    body: {
      p_idempotency_key: "fa-1",
      p_name: "Example Maple House building",
      p_asset_class: "residential_rental",
      p_placed_in_service: "2025-01-15",
      p_cost_basis_minor: 30000000,
      p_project_id: PROJECT,
      p_land_minor: 5000000,
      p_salvage_minor: 0,
      p_recovery_years: null,
      p_expense_category_id: null,
      p_prior_depreciation_minor: 0,
      p_prior_through: null,
      p_currency: null,
      p_description: null,
    },
  });
});

Deno.test("create_fixed_asset refuses bad arguments before any call, naming the field", async () => {
  const { calls, rpc } = rpcOf(() => ({ status: 200, json: { ok: true, data: {} } }));
  const base = { idempotency_key: "fa-2", name: "Example shed", asset_class: "macrs_7", placed_in_service: "2025-01-01", cost_basis_minor: 100000 };
  for (
    const bad of [
      { ...base, asset_class: "macrs_39" },
      { ...base, asset_class: "straight_line" },
      { ...base, recovery_years: 10 },
      { ...base, asset_class: "straight_line", recovery_years: 10.3 },
      { ...base, cost_basis_minor: 0 },
      { ...base, cost_basis_minor: 12.5 },
      { ...base, placed_in_service: "2025-02-30" },
      // FLOW-870: placed in service from 1950 on.
      { ...base, placed_in_service: "1949-12-31" },
      { ...base, prior_depreciation_minor: 1000 },
      { ...base, prior_through: "2025-12-31" },
      { ...base, currency: "usd" },
      { ...base, company_id: PROJECT },
    ]
  ) {
    const result = await callTool("create_fixed_asset", bad, ["write"], rpc);
    assertEquals(okOf(result), false, JSON.stringify(bad));
    assertEquals(errorOf(result)?.code, "validation");
  }
  assertEquals(calls.length, 0);
  assertEquals(okOf(await callTool("create_fixed_asset", base, ["read"], rpc)), false);
  assertEquals(calls.length, 0);
});

Deno.test("update_fixed_asset sends only the changes; an empty or unknown change is refused", async () => {
  const { calls, rpc } = rpcOf(() => ({ status: 200, json: { ok: false, error: { code: "refused", message: "depreciation is already posted" } } }));
  const refused = await callTool("update_fixed_asset", { idempotency_key: "fa-3", asset_id: ASSET, changes: { placed_in_service: "2020-01-01" } }, ["write"], rpc);
  assertEquals(errorOf(refused)?.message, "depreciation is already posted");
  assertEquals(calls.at(-1), {
    name: "mcp_update_fixed_asset",
    body: { p_idempotency_key: "fa-3", p_asset_id: ASSET, p_changes: { placed_in_service: "2020-01-01" } },
  });
  const before = calls.length;
  assertEquals(okOf(await callTool("update_fixed_asset", { idempotency_key: "fa-4", asset_id: ASSET, changes: {} }, ["write"], rpc)), false);
  assertEquals(okOf(await callTool("update_fixed_asset", { idempotency_key: "fa-5", asset_id: ASSET, changes: { disposed_on: "2026-01-01" } }, ["write"], rpc)), false);
  // FLOW-870: placed in service from 1950 on.
  assertEquals(okOf(await callTool("update_fixed_asset", { idempotency_key: "fa-6", asset_id: ASSET, changes: { placed_in_service: "1949-12-31" } }, ["write"], rpc)), false);
  assertEquals(calls.length, before);
});

Deno.test("dispose_fixed_asset and delete_fixed_asset map their arguments", async () => {
  const { calls, rpc } = rpcOf(() => ({ status: 200, json: { ok: true, data: {} } }));
  await callTool("dispose_fixed_asset", { idempotency_key: "fa-6", asset_id: ASSET, disposed_on: "2026-06-30", kind: "sold", proceeds_minor: 150000 }, ["write"], rpc);
  assertEquals(calls.at(-1), {
    name: "mcp_dispose_fixed_asset",
    body: { p_idempotency_key: "fa-6", p_asset_id: ASSET, p_disposed_on: "2026-06-30", p_kind: "sold", p_proceeds_minor: 150000 },
  });
  assertEquals(okOf(await callTool("dispose_fixed_asset", { idempotency_key: "fa-7", asset_id: ASSET, disposed_on: "2026-06-30", kind: "stolen" }, ["write"], rpc)), false);
  await callTool("delete_fixed_asset", { idempotency_key: "fa-8", asset_id: ASSET }, ["write"], rpc);
  assertEquals(calls.at(-1), { name: "mcp_delete_fixed_asset", body: { p_idempotency_key: "fa-8", p_asset_id: ASSET } });
});

Deno.test("get_fixed_asset: null is not_found; list_fixed_assets filters", async () => {
  let answer: unknown = null;
  const { calls, rpc } = rpcOf(() => ({ status: 200, json: answer }));
  assertEquals(errorOf(await callTool("get_fixed_asset", { asset_id: ASSET }, ["read"], rpc))?.code, "not_found");
  answer = { asset_id: ASSET, rows: [] };
  assertEquals(okOf(await callTool("get_fixed_asset", { asset_id: ASSET }, ["read"], rpc)), true);
  answer = { assets: [] };
  assertEquals(okOf(await callTool("list_fixed_assets", { status: "disposed", project_id: PROJECT }, ["read"], rpc)), true);
  assertEquals(calls.at(-1), { name: "mcp_list_fixed_assets", body: { p_status: "disposed", p_project_id: PROJECT } });
  assertEquals(okOf(await callTool("list_fixed_assets", { status: "sold" }, ["read"], rpc)), false);
});

Deno.test("FLOW-1396: get_fixed_asset's rows option goes only when given; none needs no rows[]", async () => {
  let answer: unknown = { asset_id: ASSET, rows: [] };
  const { calls, rpc } = rpcOf(() => ({ status: 200, json: answer }));
  assertEquals(okOf(await callTool("get_fixed_asset", { asset_id: ASSET }, ["read"], rpc)), true);
  assertEquals(calls.at(-1), { name: "mcp_get_fixed_asset", body: { p_asset_id: ASSET } });
  assertEquals(okOf(await callTool("get_fixed_asset", { asset_id: ASSET, rows: "planned" }, ["read"], rpc)), true);
  assertEquals(calls.at(-1), { name: "mcp_get_fixed_asset", body: { p_asset_id: ASSET, p_rows: "planned" } });
  answer = { asset_id: ASSET };
  assertEquals(okOf(await callTool("get_fixed_asset", { asset_id: ASSET, rows: "none" }, ["read"], rpc)), true);
  assertEquals(okOf(await callTool("get_fixed_asset", { asset_id: ASSET, rows: "all" }, ["read"], rpc)), false);
  assertEquals(okOf(await callTool("get_fixed_asset", { asset_id: ASSET, rows: "some" }, ["read"], rpc)), false);
});
