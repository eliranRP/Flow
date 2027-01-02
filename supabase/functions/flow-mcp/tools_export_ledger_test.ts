// Flow MCP tests: export_report's accounting reports (FLOW-1388) map their arguments to FLOW-1386's reads,
// build the grids the json shows, render as PDF, Excel and CSV, and refuse bad arguments before any read.
import { assert, assertEquals } from "jsr:@std/assert@1";
import { PDFDocument } from "npm:pdf-lib@1.17.1";
import { exportReport } from "./tools_export.ts";
import type { ToolResult } from "./tools_args.ts";
import { rpcOf } from "./tools_test_support.ts";

const NOW = new Date("2026-06-30T09:00:00Z");
const PROJECT = "77777777-7777-4777-8777-777777777777";
const ACCOUNT = "88888888-8888-4888-8888-888888888888";

const errorOf = (r: ToolResult) => r.structuredContent.ok ? null : r.structuredContent.error;
type Json = { reports: { report: string; title: string; period: string; projects: string; grids: { currency: string; columns: string[]; rows: { kind: string; label: string; amounts_minor: (number | null)[] }[]; notes: string[] }[] }[] };
const jsonOf = (r: ToolResult) => (r.structuredContent.ok ? r.structuredContent.data : null) as Json;

const ANSWERS: Record<string, unknown> = {
  mcp_company_header: { name: "Example Ledger Co", projects: [{ id: PROJECT, name: "Example Oak House" }] },
  mcp_trial_balance: {
    as_of: "2026-06-30",
    year_start: "2026-01-01",
    currencies: [{
      currency: "USD",
      accounts: [
        { name: "Bank/Clearing", type: "asset", debit_minor: 210000, credit_minor: 0 },
        { name: "Example rent", type: "income", debit_minor: 0, credit_minor: 250000 },
        { name: "Example repairs", type: "expense", debit_minor: 40000, credit_minor: 0 },
      ],
      total_debit_minor: 250000,
      total_credit_minor: 250000,
      balanced: true,
    }],
  },
  mcp_general_ledger: {
    accounts: [
      { currency: "USD", name: "Bank/Clearing", type: "asset", opening_minor: 0, debit_minor: 250000, credit_minor: 40000, closing_minor: 210000 },
    ],
    account: { account_id: ACCOUNT, name: "Bank/Clearing", type: "asset" },
    opening: [{ currency: "USD", balance_minor: 1000 }],
    lines: [
      { date: "2026-02-03", description: "Example tenant rent", currency: "USD", debit_minor: 250000, credit_minor: 0, balance_minor: 251000 },
    ],
    has_more: false,
  },
  mcp_export_journal: {
    entries: [{
      date: "2026-02-03",
      currency: "USD",
      description: "Example tenant rent",
      legs: [
        { account_name: "Bank/Clearing", debit_minor: 250000, credit_minor: 0 },
        { account_name: "Example rent", debit_minor: 0, credit_minor: 250000 },
      ],
    }],
  },
  mcp_cash_flow_statement: {
    currencies: [{
      currency: "USD",
      net_income_minor: 200000,
      depreciation_minor: 10000,
      operating: { total_minor: 210000, changes: [] },
      investing: { total_minor: -50000, changes: [{ name: "Property", amount_minor: -50000 }] },
      financing: { total_minor: 50000, changes: [{ name: "Loan principal", amount_minor: 50000 }] },
      net_change_minor: 210000,
      cash_opening_minor: 0,
      cash_change_minor: 210000,
      cash_closing_minor: 210000,
      reconciles: true,
    }],
  },
  mcp_depreciation_schedule: {
    year: 2026,
    assets: [{ name: "Example Oak House building", project_name: "Example Oak House", currency: "USD", cost_basis_minor: 27500000, accumulated_start_minor: 0, depreciation_minor: 912879, accumulated_end_minor: 912879, net_book_value_end_minor: 26587121, planned_minor: 500000 }],
  },
};

const rpc = () => rpcOf((name) => ({ status: 200, json: ANSWERS[name] ?? null }));

Deno.test("trial_balance: the accounts by type, the total, and the read's arguments", async () => {
  const { calls, rpc: call } = rpc();
  const result = await exportReport({ kind: "trial_balance", format: "json", as_of: "2026-06-30", project_id: PROJECT.toUpperCase() }, call, NOW);
  assertEquals(calls.find((c) => c.name === "mcp_trial_balance")?.body, { p_as_of: "2026-06-30", p_year_start: null, p_project_id: PROJECT });
  const report = jsonOf(result).reports[0];
  assertEquals([report.report, report.title, report.projects], ["trial_balance", "מאזן בוחן", "Example Oak House"]);
  assertEquals(report.grids[0].columns, ["חובה", "זכות"]);
  assertEquals(report.grids[0].rows.at(-1), { kind: "net", label: "סה״כ", amounts_minor: [250000, 250000], total_minor: null } as never);
  assertEquals(report.grids[0].rows.filter((r) => r.kind === "row").map((r) => r.label), ["Bank/Clearing", "Example rent", "Example repairs"]);
});

Deno.test("general_ledger: every account, or one account's lines from its opening", async () => {
  const { calls, rpc: call } = rpc();
  const summary = jsonOf(await exportReport({ kind: "general_ledger", format: "json", from: "2026-01-01", to: "2026-06-30" }, call, NOW)).reports[0];
  assertEquals(summary.grids[0].rows.find((r) => r.kind === "row")?.amounts_minor, [0, 250000, 40000, 210000]);
  const one = jsonOf(await exportReport({ kind: "general_ledger", format: "json", from: "2026-01-01", to: "2026-06-30", account_id: ACCOUNT }, call, NOW)).reports[0];
  assertEquals(one.title, "כרטסת: Bank/Clearing");
  assertEquals(one.grids[0].rows.map((r) => r.amounts_minor), [[null, null, 1000], [250000, 0, 251000]]);
  assertEquals(calls.filter((c) => c.name === "mcp_general_ledger").at(-1)?.body.p_account_id, ACCOUNT);
});

Deno.test("journal, cash_flow and depreciation_schedule build their grids", async () => {
  const { rpc: call } = rpc();
  const journal = jsonOf(await exportReport({ kind: "journal", format: "json", from: "2026-01-01", to: "2026-06-30" }, call, NOW)).reports[0];
  assertEquals(journal.grids[0].rows.map((r) => r.amounts_minor), [[250000, 0], [0, 250000]]);
  const cash = jsonOf(await exportReport({ kind: "cash_flow", format: "json", from: "2026-01-01", to: "2026-06-30" }, call, NOW)).reports[0];
  assertEquals(cash.grids[0].rows.find((r) => r.label === "שינוי במזומנים")?.amounts_minor, [210000]);
  const dep = jsonOf(await exportReport({ kind: "depreciation_schedule", format: "json", year: 2026 }, call, NOW)).reports[0];
  assertEquals(dep.grids[0].rows.at(-1)?.amounts_minor, [27500000, 0, 912879, 912879, 26587121]);
  assertEquals(dep.grids[0].notes.length, 1);
});

Deno.test("every kind renders as PDF, Excel and CSV, named for the report", async () => {
  const cases: [Record<string, unknown>, string][] = [
    [{ kind: "trial_balance" }, "מאזן-בוחן"],
    [{ kind: "general_ledger", from: "2026-01-01", to: "2026-06-30" }, "כרטסת"],
    [{ kind: "journal", from: "2026-01-01", to: "2026-06-30" }, "יומן"],
    [{ kind: "cash_flow", from: "2026-01-01", to: "2026-06-30" }, "תזרים-מזומנים"],
    [{ kind: "depreciation_schedule" }, "לוח-פחת"],
  ];
  for (const [args, word] of cases) {
    for (const format of ["pdf", "xlsx", "csv"]) {
      const { rpc: call } = rpc();
      const result = await exportReport({ ...args, format }, call, NOW);
      assert(result.structuredContent.ok, `${String(args.kind)} ${format}`);
      const data = result.structuredContent.data as { file_name: string; size_bytes: number };
      assert(data.file_name.startsWith(word), data.file_name);
      assert(data.size_bytes > 100);
      assertEquals(result.files?.length, 1);
    }
  }
});

Deno.test("bad arguments are refused before any read", async () => {
  const { calls, rpc: call } = rpc();
  for (
    const args of [
      { kind: "general_ledger" },
      { kind: "journal", from: "2026-06-30", to: "2026-01-01" },
      { kind: "cash_flow", from: "2026-01-01", to: "2026-06-30", columns: "month" },
      { kind: "trial_balance", year: 2026 },
      { kind: "journal", from: "2026-01-01", to: "2026-06-30", account_id: ACCOUNT },
      { kind: "depreciation_schedule", format: "docx" },
      { kind: "trial_balance", as_of: "2026-03-31", year_start: "2026-04-01" },
      { kind: "trial_balance", from: "2026-01-01", to: "2026-06-30" },
      { kind: "depreciation_schedule", from: "2026-01-01" },
    ]
  ) {
    assertEquals(errorOf(await exportReport(args, call, NOW))?.code, "validation", JSON.stringify(args));
  }
  assertEquals(calls.length, 0);
});

Deno.test("another company's project is not_found; a refused read is refused", async () => {
  const { rpc: call } = rpc();
  assertEquals(errorOf(await exportReport({ kind: "trial_balance", project_id: "99999999-9999-4999-8999-999999999999" }, call, NOW))?.code, "not_found");
  const { rpc: failing } = rpcOf((name) => (name === "mcp_company_header" ? { status: 200, json: ANSWERS.mcp_company_header } : { status: 500, json: null }));
  assertEquals(errorOf(await exportReport({ kind: "trial_balance" }, failing, NOW))?.code, "refused");
});

Deno.test("FLOW-1396 and FLOW-1450: the ledger and the journal are one read each, and the header asks for no order", async () => {
  const { calls, rpc: call } = rpc();
  const period = { format: "json", from: "2026-01-01", to: "2026-06-30" };
  await exportReport({ kind: "general_ledger", ...period, account_id: ACCOUNT }, call, NOW);
  await exportReport({ kind: "journal", ...period, project_id: PROJECT }, call, NOW);
  assertEquals(calls.map((c) => c.name), ["mcp_company_header", "mcp_general_ledger", "mcp_company_header", "mcp_export_journal"]);
  assertEquals(calls[0].body, { p_today: "2026-06-30", p_ordered: false });
  // The ledger asks for one line more than a file holds, without the ids the file does not show.
  assertEquals([calls[1].body.p_limit, calls[1].body.p_offset, calls[1].body.p_export], [5001, 0, true]);
  assertEquals(calls[3].body, { p_from: "2026-01-01", p_to: "2026-06-30", p_project_id: PROJECT, p_max_rows: 5000 });
});

Deno.test("the ledger PDF's dates are the report's own time", async () => {
  const { rpc: call } = rpcOf((name) => ({ status: 200, json: ANSWERS[name] ?? null }));
  const result = await exportReport({ kind: "general_ledger", format: "pdf", from: "2026-01-01", to: "2026-06-30", account_id: ACCOUNT }, call, NOW);
  assert(result.structuredContent.ok);
  const bytes = Uint8Array.from(atob(result.files?.[0]?.base64 ?? ""), (char) => char.charCodeAt(0));
  const doc = await PDFDocument.load(bytes, { updateMetadata: false });
  assertEquals(doc.getCreationDate()?.toISOString(), NOW.toISOString());
  assertEquals(doc.getModificationDate()?.toISOString(), NOW.toISOString());
});

Deno.test("FLOW-1450: the ledger file is the same bytes with or without the lines' ids and in any project order", async () => {
  const projects = [{ id: PROJECT, name: "Example Oak House" }, { id: "99999999-9999-4999-8999-999999999999", name: "Example Pine Court" }];
  const line = { date: "2026-02-03", description: "Example rent", reference: "R-1", project_name: "Example Oak House", currency: "USD", debit_minor: 100, credit_minor: 0, balance_minor: 100 };
  const bytes = async (extra: Record<string, unknown>, order: typeof projects, format: string) => {
    const { rpc: call } = rpcOf((name) => ({
      status: 200,
      json: name === "mcp_company_header" ? { name: "Example Ledger Co", projects: order } : { account: { name: "Bank" }, opening: [], lines: [{ ...line, ...extra }], has_more: false },
    }));
    const result = await exportReport({ kind: "general_ledger", format, from: "2026-01-01", to: "2026-06-30", account_id: ACCOUNT, project_id: PROJECT }, call, NOW);
    assert(result.structuredContent.ok);
    return result.files?.[0];
  };
  for (const format of ["pdf", "xlsx", "csv", "json"]) {
    assertEquals(await bytes({}, [...projects].reverse(), format), await bytes({ transaction_id: "t1", project_id: PROJECT }, projects, format), format);
  }
});

Deno.test("more than 5000 rows is refused after one read; 5000 lines are written", async () => {
  const lines = (n: number) => Array.from({ length: n }, () => ({ date: "2026-02-03", currency: "USD", debit_minor: 1, credit_minor: 0, balance_minor: 1 }));
  const ledger = (n: number) => rpcOf((name) => name === "mcp_company_header" ? { status: 200, json: ANSWERS.mcp_company_header } : { status: 200, json: { account: { name: "Bank" }, opening: [], lines: lines(n), has_more: n > 5000 } });
  const over = ledger(5001);
  const result = await exportReport({ kind: "general_ledger", format: "json", from: "2026-01-01", to: "2026-06-30", account_id: ACCOUNT }, over.rpc, NOW);
  assertEquals(errorOf(result)?.code, "validation");
  assertEquals(over.calls.filter((c) => c.name === "mcp_general_ledger").length, 1);
  const exact = ledger(5000);
  assert((await exportReport({ kind: "general_ledger", format: "json", from: "2026-01-01", to: "2026-06-30", account_id: ACCOUNT }, exact.rpc, NOW)).structuredContent.ok);
  assertEquals(exact.calls.filter((c) => c.name === "mcp_general_ledger").length, 1);
  // FLOW-870: the journal's rows (headings and legs) are counted by mcp_export_journal (pgTAP flow_1450).
  const { calls, rpc: call } = rpcOf((name) => ({ status: 200, json: name === "mcp_company_header" ? ANSWERS.mcp_company_header : { too_long: true } }));
  const long = errorOf(await exportReport({ kind: "journal", format: "json", from: "2026-01-01", to: "2026-06-30" }, call, NOW));
  assertEquals([long?.code, long?.message], ["validation", errorOf(result)?.message]);
  assertEquals(long?.message, "more than 5000 lines for one file: pick a shorter period");
  assertEquals(calls.map((c) => c.name), ["mcp_company_header", "mcp_export_journal"]);
});

Deno.test("one account: an unknown account is not_found; a currency with only an opening balance keeps its grid", async () => {
  const { rpc: none } = rpcOf((name) => ({ status: 200, json: name === "mcp_company_header" ? ANSWERS.mcp_company_header : null }));
  assertEquals(errorOf(await exportReport({ kind: "general_ledger", from: "2026-01-01", to: "2026-06-30", account_id: ACCOUNT }, none, NOW))?.code, "not_found");
  const { rpc: call } = rpcOf((name) =>
    name === "mcp_company_header" ? { status: 200, json: ANSWERS.mcp_company_header } : { status: 200, json: { account: { name: "Bank" }, opening: [{ currency: "EUR", balance_minor: 700 }], lines: [], has_more: false } }
  );
  const report = jsonOf(await exportReport({ kind: "general_ledger", format: "json", from: "2026-01-01", to: "2026-06-30", account_id: ACCOUNT }, call, NOW)).reports[0];
  assertEquals(report.grids.map((g) => [g.currency, g.rows[0].amounts_minor]), [["EUR", [null, null, 700]]]);
});

Deno.test("as_of and year default to today's date, as the P&L's do", async () => {
  const { calls, rpc: call } = rpc();
  await exportReport({ kind: "trial_balance", format: "json" }, call, NOW);
  await exportReport({ kind: "depreciation_schedule", format: "json" }, call, NOW);
  assertEquals(calls.find((c) => c.name === "mcp_trial_balance")?.body.p_as_of, "2026-06-30");
  assertEquals(calls.find((c) => c.name === "mcp_depreciation_schedule")?.body.p_year, 2026);
});
