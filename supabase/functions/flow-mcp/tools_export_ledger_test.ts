// Flow MCP tests: export_report's accounting reports (FLOW-1388) map their arguments to FLOW-1386's reads,
// build the grids the json shows, render as PDF, Excel and CSV, and refuse bad arguments before any read.
import { assert, assertEquals } from "jsr:@std/assert@1";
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
  get_dashboard: { name: "Example Ledger Co", projects: [{ id: PROJECT, name: "Example Oak House" }] },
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
  mcp_journal: {
    entries: [{
      transaction_id: "t1",
      date: "2026-02-03",
      currency: "USD",
      description: "Example tenant rent",
      legs: [
        { account_name: "Bank/Clearing", debit_minor: 250000, credit_minor: 0 },
        { account_name: "Example rent", debit_minor: 0, credit_minor: 250000 },
      ],
      balanced: true,
    }],
    has_more: false,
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
  const { rpc: failing } = rpcOf((name) => (name === "get_dashboard" ? { status: 200, json: ANSWERS.get_dashboard } : { status: 500, json: null }));
  assertEquals(errorOf(await exportReport({ kind: "trial_balance" }, failing, NOW))?.code, "refused");
});

Deno.test("the ledger and the journal are read page by page, from the rows already read", async () => {
  const line = (i: number) => ({ date: "2026-02-03", description: `Example line ${String(i)}`, currency: "USD", debit_minor: 100, credit_minor: 0, balance_minor: 100 * (i + 1) });
  const { calls, rpc: call } = rpcOf((name, body) => {
    if (name === "get_dashboard") return { status: 200, json: ANSWERS.get_dashboard };
    const offset = Number(body.p_offset);
    if (name === "mcp_journal") {
      const entries = offset === 0 ? [(ANSWERS.mcp_journal as { entries: unknown[] }).entries[0]] : [(ANSWERS.mcp_journal as { entries: unknown[] }).entries[0]];
      return { status: 200, json: { entries, has_more: offset === 0 } };
    }
    const lines = offset === 0 ? [line(0), line(1)] : [line(2)];
    return { status: 200, json: { account: { name: "Bank/Clearing" }, opening: [], lines, has_more: offset === 0 } };
  });
  const gl = jsonOf(await exportReport({ kind: "general_ledger", format: "json", from: "2026-01-01", to: "2026-06-30", account_id: ACCOUNT }, call, NOW)).reports[0];
  assertEquals(gl.grids[0].rows.length, 4);
  assertEquals(calls.filter((c) => c.name === "mcp_general_ledger").map((c) => c.body.p_offset), [0, 2]);
  const journal = jsonOf(await exportReport({ kind: "journal", format: "json", from: "2026-01-01", to: "2026-06-30" }, call, NOW)).reports[0];
  assertEquals(journal.grids[0].rows.length, 4);
  assertEquals(calls.filter((c) => c.name === "mcp_journal").map((c) => c.body.p_offset), [0, 1]);
});

Deno.test("more than 5000 lines is refused; an empty page ends the loop", async () => {
  const many = Array.from({ length: 500 }, () => ({ date: "2026-02-03", currency: "USD", debit_minor: 1, credit_minor: 0, balance_minor: 1 }));
  const { rpc: call } = rpcOf((name) => name === "get_dashboard" ? { status: 200, json: ANSWERS.get_dashboard } : { status: 200, json: { account: { name: "Bank" }, opening: [], lines: many, has_more: true } });
  const result = await exportReport({ kind: "general_ledger", format: "json", from: "2026-01-01", to: "2026-06-30", account_id: ACCOUNT }, call, NOW);
  assertEquals(errorOf(result)?.code, "validation");
  const { calls, rpc: empty } = rpcOf((name) => name === "get_dashboard" ? { status: 200, json: ANSWERS.get_dashboard } : { status: 200, json: { account: { name: "Bank" }, opening: [], lines: [], has_more: true } });
  assert((await exportReport({ kind: "general_ledger", format: "json", from: "2026-01-01", to: "2026-06-30", account_id: ACCOUNT }, empty, NOW)).structuredContent.ok);
  assertEquals(calls.filter((c) => c.name === "mcp_general_ledger").length, 1);
});

Deno.test("one account: an unknown account is not_found; a currency with only an opening balance keeps its grid", async () => {
  const { rpc: none } = rpcOf((name) => ({ status: 200, json: name === "get_dashboard" ? ANSWERS.get_dashboard : null }));
  assertEquals(errorOf(await exportReport({ kind: "general_ledger", from: "2026-01-01", to: "2026-06-30", account_id: ACCOUNT }, none, NOW))?.code, "not_found");
  const { rpc: call } = rpcOf((name) =>
    name === "get_dashboard" ? { status: 200, json: ANSWERS.get_dashboard } : { status: 200, json: { account: { name: "Bank" }, opening: [{ currency: "EUR", balance_minor: 700 }], lines: [], has_more: false } }
  );
  const report = jsonOf(await exportReport({ kind: "general_ledger", format: "json", from: "2026-01-01", to: "2026-06-30", account_id: ACCOUNT }, call, NOW)).reports[0];
  assertEquals(report.grids.map((g) => [g.currency, g.rows[0].amounts_minor]), [["EUR", [null, null, 700]]]);
});

Deno.test("a trial balance and a cash flow name the currency that does not add up, and leave the one that does", async () => {
  // The warning is per currency. A file with two currencies must not stamp the broken one onto the sound one,
  // and a sound currency keeps the ordinary note so the warning cannot be stuck on.
  const trialBody = structuredClone(ANSWERS.mcp_trial_balance) as { currencies: { currency: string; balanced: boolean }[] };
  trialBody.currencies.push({ ...trialBody.currencies[0], currency: "ILS", balanced: false });
  const cashBody = structuredClone(ANSWERS.mcp_cash_flow_statement) as { currencies: { currency: string; reconciles: boolean }[] };
  cashBody.currencies.push({ ...cashBody.currencies[0], currency: "ILS", reconciles: false });
  const depBody = structuredClone(ANSWERS.mcp_depreciation_schedule) as { assets: { currency: string; planned_minor: number }[] };
  depBody.assets.push({ ...depBody.assets[0], currency: "ILS", planned_minor: 0 });
  const { rpc: call } = rpcOf((name) => ({
    status: 200,
    json: name === "mcp_trial_balance"
      ? trialBody
      : name === "mcp_cash_flow_statement"
      ? cashBody
      : name === "mcp_depreciation_schedule"
      ? depBody
      : ANSWERS[name] ?? null,
  }));
  const notes = (grids: { currency: string; notes: string[] }[]) => Object.fromEntries(grids.map((g) => [g.currency, g.notes]));
  const trial = jsonOf(await exportReport({ kind: "trial_balance", format: "json", as_of: "2026-06-30" }, call, NOW)).reports[0];
  assertEquals(notes(trial.grids), {
    USD: ["הכנסות והוצאות מ־01/01/2026; הרווח שלפני כן בשורת העודפים."],
    ILS: ["החובה והזכות אינם שווים."],
  });
  const cash = jsonOf(await exportReport({ kind: "cash_flow", format: "json", from: "2026-01-01", to: "2026-06-30" }, call, NOW)).reports[0];
  assertEquals(notes(cash.grids), {
    USD: ["שיטה עקיפה; מתאים לשינוי בחשבונות הבנק."],
    ILS: ["השינוי אינו מתאים לשינוי בחשבונות הבנק."],
  });
  const dep = jsonOf(await exportReport({ kind: "depreciation_schedule", format: "json", year: 2026 }, call, NOW)).reports[0];
  assertEquals(notes(dep.grids), {
    ILS: [],
    USD: ["פחת השנה כולל חודשים שעוד לא נרשמו (נרשמים בסוף כל חודש)."],
  });
});

Deno.test("as_of and year default to today's date, as the P&L's do", async () => {
  const { calls, rpc: call } = rpc();
  await exportReport({ kind: "trial_balance", format: "json" }, call, NOW);
  await exportReport({ kind: "depreciation_schedule", format: "json" }, call, NOW);
  assertEquals(calls.find((c) => c.name === "mcp_trial_balance")?.body.p_as_of, "2026-06-30");
  assertEquals(calls.find((c) => c.name === "mcp_depreciation_schedule")?.body.p_year, 2026);
});
