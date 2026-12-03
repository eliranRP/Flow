// Flow MCP tools tests: get_dashboard's has_open_imported_invoices (FLOW-1392) stays out of the reads that use it. Fixtures: tools_test_support.ts.
import { assertEquals } from "jsr:@std/assert@1";
import { callTool } from "./tools.ts";
import { rpcOf } from "./tools_test_support.ts";

Deno.test("get_totals and list_projects leave out get_dashboard's has_open_imported_invoices (FLOW-1392)", async () => {
  const dashboard = {
    company_id: "company-a",
    name: "Example Holdings LLC",
    basis: "cash",
    income_agorot: 1,
    direct_agorot: 0,
    shared_agorot: 0,
    overhead_agorot: 0,
    expense_agorot: 0,
    net_profit_agorot: 1,
    active_projects: 1,
    review_count: 0,
    projects: [],
    has_open_imported_invoices: true,
  };
  const { rpc } = rpcOf((name) => name === "get_dashboard" ? { status: 200, json: dashboard } : { status: 500, json: null });
  const totals = await callTool("get_totals", {}, ["read"], rpc);
  assertEquals(totals.isError, false);
  assertEquals(JSON.stringify(totals.structuredContent).includes("has_open_imported_invoices"), false);
  const projects = await callTool("list_projects", {}, ["read"], rpc);
  assertEquals(projects.isError, false);
  assertEquals(JSON.stringify(projects.structuredContent).includes("has_open_imported_invoices"), false);
});
