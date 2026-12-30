// Flow MCP tests: the extended reports (FLOW-1386, decision 0275) map their arguments, refuse bad
// periods before any read, and compose the period comparisons from the existing statements.
import { assertEquals } from "jsr:@std/assert@1";
import { callTool } from "./tools.ts";
import type { ToolResult } from "./tools_args.ts";
import { monthsOf } from "./tools_reports_ext.ts";
import { rpcOf } from "./tools_test_support.ts";

const okOf = (r: ToolResult) => r.structuredContent.ok;
const dataOf = (r: ToolResult) => (r.structuredContent.ok ? r.structuredContent.data : null) as Record<string, unknown>;
const errorOf = (r: ToolResult) => r.structuredContent.ok ? null : r.structuredContent.error;

function pnl(income: number, expense: number, repairs: number) {
  return {
    basis: "cash",
    projects: [],
    currencies: [{
      currency: "USD",
      income_minor: income,
      expense_minor: expense,
      net_minor: income - expense,
      income: [{ id: "c-rent", name: "Example rent", amount_minor: income }],
      expense: [{ id: "c-repairs", name: "Example repairs", amount_minor: repairs }, { id: "c-tax", name: "Example tax", amount_minor: expense - repairs }],
    }],
  };
}

Deno.test("the SQL reports map their arguments and refuse a bad period before any read", async () => {
  const { calls, rpc } = rpcOf(() => ({ status: 200, json: { currencies: [] } }));
  await callTool("get_trial_balance", { as_of: "2026-06-30" }, ["read"], rpc);
  assertEquals(calls.at(-1), { name: "mcp_trial_balance", body: { p_as_of: "2026-06-30", p_year_start: null, p_project_id: null } });
  await callTool("get_general_ledger", { from: "2026-01-01", to: "2026-06-30", currency: "USD", limit: 10 }, ["read"], rpc);
  assertEquals(calls.at(-1), {
    name: "mcp_general_ledger",
    body: { p_from: "2026-01-01", p_to: "2026-06-30", p_account_id: null, p_project_id: null, p_currency: "USD", p_limit: 10, p_offset: 0 },
  });
  await callTool("get_cash_flow_statement", { from: "2026-01-01", to: "2026-06-30" }, ["read"], rpc);
  assertEquals(calls.at(-1)?.name, "mcp_cash_flow_statement");
  await callTool("get_depreciation_schedule", { year: 2026 }, ["read"], rpc);
  assertEquals(calls.at(-1), { name: "mcp_depreciation_schedule", body: { p_year: 2026, p_project_id: null } });
  const before = calls.length;
  for (
    const [name, args] of [
      ["get_general_ledger", { from: "2026-06-30", to: "2026-01-01" }],
      ["get_journal", { from: "2026-01-01" }],
      ["get_cash_flow_statement", { from: "2026-02-30", to: "2026-03-01" }],
      ["get_trial_balance", { as_of: "2026-01-01", year_start: "2026-02-01" }],
      ["get_depreciation_schedule", { year: 1900 }],
      ["get_pnl_comparison", { from: "2026-01-01", to: "2026-03-31", compare: "quarters" }],
    ] as const
  ) {
    assertEquals(errorOf(await callTool(name, args as Record<string, unknown>, ["read"], rpc))?.code, "validation", name);
  }
  assertEquals(calls.length, before);
});

Deno.test("get_general_ledger: an unknown account is not_found", async () => {
  const { rpc } = rpcOf(() => ({ status: 200, json: null }));
  const r = await callTool("get_general_ledger", { from: "2026-01-01", to: "2026-06-30", account_id: "44444444-4444-4444-8444-444444444444" }, ["read"], rpc);
  assertEquals(errorOf(r)?.code, "not_found");
});

Deno.test("get_pnl_comparison: previous_year reads the same dates a year earlier and gives each change", async () => {
  const { calls, rpc } = rpcOf((_name, body) => ({ status: 200, json: body.p_from === "2026-01-01" ? pnl(300000, 100000, 40000) : pnl(200000, 120000, 70000) }));
  const r = await callTool("get_pnl_comparison", { from: "2026-01-01", to: "2026-03-31", compare: "previous_year" }, ["read"], rpc);
  assertEquals(okOf(r), true);
  assertEquals(calls.map((c) => [c.body.p_from, c.body.p_to]), [["2026-01-01", "2026-03-31"], ["2025-01-01", "2025-03-31"]]);
  const usd = (dataOf(r).currencies as Record<string, unknown>[])[0];
  assertEquals(usd.net, { current_minor: 200000, previous_minor: 80000, change_minor: 120000, change_percent: 150 });
  const lines = usd.lines as Record<string, unknown>[];
  assertEquals(lines[0], { kind: "income", category_id: "c-rent", name: "Example rent", current_minor: 300000, previous_minor: 200000, change_minor: 100000, change_percent: 50 });
  assertEquals(lines.find((l) => l.name === "Example repairs")?.change_minor, -30000);
});

Deno.test("get_pnl_comparison: previous_period is the same number of days just before", async () => {
  const { calls, rpc } = rpcOf(() => ({ status: 200, json: pnl(1, 0, 0) }));
  await callTool("get_pnl_comparison", { from: "2026-03-01", to: "2026-03-31", compare: "previous_period" }, ["read"], rpc);
  assertEquals(calls.map((c) => [c.body.p_from, c.body.p_to]), [["2026-03-01", "2026-03-31"], ["2026-01-29", "2026-02-28"]]);
});

Deno.test("get_pnl_comparison: months gives one column per month, clipped to the period", async () => {
  assertEquals(monthsOf("2026-01-15", "2026-03-10"), [
    { from: "2026-01-15", to: "2026-01-31", month: "2026-01" },
    { from: "2026-02-01", to: "2026-02-28", month: "2026-02" },
    { from: "2026-03-01", to: "2026-03-10", month: "2026-03" },
  ]);
  const { rpc } = rpcOf((_name, body) => ({ status: 200, json: pnl(body.p_from === "2026-02-01" ? 500 : 100, 0, 0) }));
  const r = await callTool("get_pnl_comparison", { from: "2026-01-15", to: "2026-03-10", compare: "months" }, ["read"], rpc);
  const usd = (dataOf(r).currencies as Record<string, unknown>[])[0];
  assertEquals(usd.income_minor, [100, 500, 100]);
  assertEquals(errorOf(await callTool("get_pnl_comparison", { from: "2024-01-01", to: "2026-03-10", compare: "months" }, ["read"], rpc))?.code, "validation");
});

Deno.test("get_balance_sheet_comparison gives each account's change", async () => {
  const sheet = (property: number) => ({
    currencies: [{
      currency: "USD",
      assets: { total_minor: property, accounts: [{ account_id: "a-prop", name: "Property", balance_minor: property }] },
      liabilities: { total_minor: 0, accounts: [] },
      equity: { total_minor: 0, accounts: [] },
      retained_earnings_minor: property,
    }],
  });
  const { rpc } = rpcOf((_name, body) => ({ status: 200, json: sheet(body.p_as_of === "2026-06-30" ? 300 : 200) }));
  const r = await callTool("get_balance_sheet_comparison", { as_of: "2026-06-30", compare_as_of: "2025-12-31" }, ["read"], rpc);
  const usd = (dataOf(r).currencies as Record<string, unknown>[])[0];
  assertEquals((usd.accounts as Record<string, unknown>[])[0], {
    section: "assets",
    account_id: "a-prop",
    name: "Property",
    current_minor: 300,
    previous_minor: 200,
    change_minor: 100,
    change_percent: 50,
  });
});

// FLOW-1388: the #1364 review's coverage.
const PROJ = "99999999-9999-4999-8999-999999999990";

Deno.test("project_id passes through to every SQL report", async () => {
  const { calls, rpc } = rpcOf(() => ({ status: 200, json: { currencies: [], entries: [], accounts: [], assets: [] } }));
  await callTool("get_trial_balance", { project_id: PROJ }, ["read"], rpc);
  await callTool("get_general_ledger", { from: "2026-01-01", to: "2026-01-31", project_id: PROJ }, ["read"], rpc);
  await callTool("get_journal", { from: "2026-01-01", to: "2026-01-31", project_id: PROJ, limit: 5, offset: 10 }, ["read"], rpc);
  await callTool("get_cash_flow_statement", { from: "2026-01-01", to: "2026-01-31", project_id: PROJ }, ["read"], rpc);
  await callTool("get_depreciation_schedule", { project_id: PROJ }, ["read"], rpc);
  assertEquals(calls.map((c) => c.body.p_project_id), [PROJ, PROJ, PROJ, PROJ, PROJ]);
  assertEquals(calls[2], { name: "mcp_journal", body: { p_from: "2026-01-01", p_to: "2026-01-31", p_project_id: PROJ, p_limit: 5, p_offset: 10 } });
  assertEquals(calls[3], { name: "mcp_cash_flow_statement", body: { p_from: "2026-01-01", p_to: "2026-01-31", p_project_id: PROJ } });
});

Deno.test("get_journal passes the journal through; an unknown project is not_found; a failed read is refused", async () => {
  const journal = { entries: [{ transaction_id: "t1", legs: [], balanced: true }], has_more: false, limit: 50, offset: 0 };
  const { rpc } = rpcOf(() => ({ status: 200, json: journal }));
  assertEquals((dataOf(await callTool("get_journal", { from: "2026-01-01", to: "2026-01-31" }, ["read"], rpc)) as typeof journal).entries.length, 1);
  const { rpc: missing } = rpcOf(() => ({ status: 404, json: { message: "project not found" } }));
  assertEquals(errorOf(await callTool("get_journal", { from: "2026-01-01", to: "2026-01-31", project_id: PROJ }, ["read"], missing))?.code, "not_found");
  assertEquals(errorOf(await callTool("get_balance_sheet_comparison", { as_of: "2026-06-30", compare_as_of: "2025-12-31", project_id: PROJ }, ["read"], missing))?.code, "not_found");
  const { rpc: broken } = rpcOf(() => ({ status: 500, json: null }));
  assertEquals(errorOf(await callTool("get_cash_flow_statement", { from: "2026-01-01", to: "2026-01-31" }, ["read"], broken))?.code, "refused");
});

Deno.test("get_pnl_comparison passes basis and project to both reads", async () => {
  const { calls, rpc } = rpcOf(() => ({ status: 200, json: pnl(1, 0, 0) }));
  await callTool("get_pnl_comparison", { from: "2026-01-01", to: "2026-03-31", compare: "previous_year", basis: "invoiced", project_id: PROJ }, ["read"], rpc);
  assertEquals(calls.map((c) => [c.body.p_basis, c.body.p_project_id]), [["invoiced", PROJ], ["invoiced", PROJ]]);
});

Deno.test("FLOW-1396: the comparisons start all their reads together, in order, and the first failure answers", async () => {
  const started: string[] = [];
  let release: () => void = () => {};
  const gate = new Promise<void>((resolve) => (release = resolve));
  const slow = (name: string, body: Record<string, unknown>) => {
    started.push(`${name}:${String(body.p_from ?? body.p_as_of)}`);
    return gate.then(() => (body.p_from === "2026-02-01" ? { status: 500, json: null } : { status: 200, json: pnl(100, 0, 0) }));
  };
  const months = callTool("get_pnl_comparison", { from: "2026-01-01", to: "2026-03-31", compare: "months" }, ["read"], (name, body) => slow(name, body));
  // Every month is asked for before any answer is given.
  await Promise.resolve();
  assertEquals(started, ["get_pnl_statement:2026-01-01", "get_pnl_statement:2026-02-01", "get_pnl_statement:2026-03-01"]);
  release();
  assertEquals(errorOf(await months)?.code, "refused");
});

Deno.test("FLOW-1396: at most 4 month reads are in flight, in month order, and the first failure in month order answers", async () => {
  let inFlight = 0;
  let most = 0;
  const started: string[] = [];
  const call = async (name: string, body: Record<string, unknown>) => {
    started.push(String(body.p_from));
    inFlight++;
    most = Math.max(most, inFlight);
    await new Promise((resolve) => setTimeout(resolve, 5));
    inFlight--;
    // January is unknown (not_found); February is refused. January answers, whichever ends first.
    if (body.p_from === "2026-01-01") return { status: 200, json: null };
    if (body.p_from === "2026-02-01") return { status: 500, json: null };
    return { status: 200, json: pnl(100, 0, 0) };
  };
  const r = await callTool("get_pnl_comparison", { from: "2026-01-01", to: "2026-12-31", compare: "months" }, ["read"], call);
  assertEquals(errorOf(r)?.code, "not_found");
  assertEquals(started.slice(0, 4), ["2026-01-01", "2026-02-01", "2026-03-01", "2026-04-01"]);
  assertEquals(most <= 4, true);
  // Nothing was started after the failures were seen: the later months are not read.
  assertEquals(started.length <= 5, true);
  const ok = await callTool("get_pnl_comparison", { from: "2026-03-01", to: "2026-12-31", compare: "months" }, ["read"], async (_n, b) => {
    inFlight++;
    most = Math.max(most, inFlight);
    await new Promise((resolve) => setTimeout(resolve, 5));
    inFlight--;
    return { status: 200, json: pnl(b.p_from === "2026-05-01" ? 7 : 1, 0, 0) };
  });
  assertEquals(((dataOf(ok).currencies as Record<string, unknown>[])[0].income_minor as number[]).length, 10);
  assertEquals(most <= 4, true);
});

Deno.test("FLOW-1396: month columns stay in month order when later months finish first", async () => {
  const delay: Record<string, number> = { "2026-01-01": 30, "2026-02-01": 5, "2026-03-01": 15 };
  const income: Record<string, number> = { "2026-01-01": 100, "2026-02-01": 500, "2026-03-01": 900 };
  const r = await callTool("get_pnl_comparison", { from: "2026-01-01", to: "2026-03-31", compare: "months" }, ["read"], async (_n, body) => {
    await new Promise((resolve) => setTimeout(resolve, delay[String(body.p_from)] ?? 0));
    return { status: 200, json: pnl(income[String(body.p_from)] ?? 0, 0, 0) };
  });
  const data = dataOf(r);
  assertEquals((data.months as { month: string }[]).map((m) => m.month), ["2026-01", "2026-02", "2026-03"]);
  assertEquals((data.currencies as Record<string, unknown>[])[0].income_minor, [100, 500, 900]);
});

Deno.test("FLOW-1396: previous_period and the balance sheet comparison answer with the first failure in the old order", async () => {
  const { rpc: pnlRpc } = rpcOf((_n, body) => (body.p_from === "2026-03-01" ? { status: 200, json: null } : { status: 500, json: null }));
  assertEquals(errorOf(await callTool("get_pnl_comparison", { from: "2026-03-01", to: "2026-03-31", compare: "previous_period" }, ["read"], pnlRpc))?.code, "not_found");
  const { rpc: sheetRpc } = rpcOf((_n, body) => (body.p_as_of === "2026-03-31" ? { status: 404, json: null } : { status: 500, json: null }));
  assertEquals(errorOf(await callTool("get_balance_sheet_comparison", { as_of: "2026-03-31", compare_as_of: "2026-02-28" }, ["read"], sheetRpc))?.code, "not_found");
  const { rpc: otherRpc } = rpcOf((_n, body) => (body.p_as_of === "2026-03-31" ? { status: 500, json: null } : { status: 404, json: null }));
  assertEquals(errorOf(await callTool("get_balance_sheet_comparison", { as_of: "2026-03-31", compare_as_of: "2026-02-28" }, ["read"], otherRpc))?.code, "not_found");
});

Deno.test("FLOW-1396: a read that throws after an earlier read was refused does not replace the refusal", async () => {
  const months = await callTool("get_pnl_comparison", { from: "2026-01-01", to: "2026-03-31", compare: "months" }, ["read"], (_n, body) => {
    if (body.p_from === "2026-01-01") return Promise.resolve({ status: 500, json: null });
    return Promise.reject(new Error("network"));
  });
  assertEquals(errorOf(months)?.code, "refused");
  const previous = await callTool("get_pnl_comparison", { from: "2026-03-01", to: "2026-03-31", compare: "previous_period" }, ["read"], (_n, body) => {
    if (body.p_from === "2026-03-01") return Promise.resolve({ status: 500, json: null });
    return Promise.reject(new Error("network"));
  });
  assertEquals(errorOf(previous)?.code, "refused");
  // With nothing refused earlier, the error is thrown, as a sequential read would.
  let thrown = "";
  try {
    await callTool("get_pnl_comparison", { from: "2026-01-01", to: "2026-03-31", compare: "months" }, ["read"], (_n, body) =>
      body.p_from === "2026-02-01" ? Promise.reject(new Error("network")) : Promise.resolve({ status: 200, json: pnl(1, 0, 0) }));
  } catch (e) {
    thrown = (e as Error).message;
  }
  assertEquals(thrown, "network");
});
