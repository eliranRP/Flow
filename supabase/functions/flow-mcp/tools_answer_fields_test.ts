// Flow MCP tests: FLOW-1452. The answers leave out repeated and always-null fields and nothing else: each
// test takes the database's whole answer and expects it with exactly the dropped keys removed.
import { assertEquals, assertStringIncludes } from "jsr:@std/assert@1";
import { callTool, toolsFor } from "./tools.ts";
import type { ToolResult } from "./tools_args.ts";
import { rpcOf } from "./tools_test_support.ts";

const ID = "22222222-2222-4222-8222-222222222222";
const LOAN = "88888888-8888-4888-8888-888888888888";

const dataOf = (r: ToolResult) => {
  if (!r.structuredContent.ok) throw new Error(r.structuredContent.error.message);
  return r.structuredContent.data;
};
/** A copy without the named keys, which must all be there: a fixture that lacks one proves nothing. */
function without(value: Record<string, unknown>, ...keys: string[]): Record<string, unknown> {
  const out = { ...value };
  for (const key of keys) {
    assertEquals(key in out, true, `the fixture has no ${key}`);
    delete out[key];
  }
  return out;
}
async function read(name: string, args: Record<string, unknown>, json: unknown) {
  const { rpc } = rpcOf(() => ({ status: 200, json: structuredClone(json) }));
  return dataOf(await callTool(name, args, ["read"], rpc));
}

const TRIO = ["disposed_on", "disposal_kind", "disposal_proceeds_minor"];
const ACTIVE = {
  asset_id: ID,
  name: "Example Maple House building",
  project_id: null,
  status: "active",
  disposed_on: null,
  disposal_kind: null,
  disposal_proceeds_minor: null,
  last_period: "2025-03-01",
};
const DISPOSED = { ...ACTIVE, status: "disposed", disposed_on: "2025-03-20", disposal_kind: "retired", disposal_proceeds_minor: null };
const ROWS = [
  { seq: 1, period: "2025-01", due_date: "2025-01-31", amount_minor: 500, kind: "prior", state: "prior", entry_id: null },
  { seq: 2, period: "2025-02", due_date: "2025-02-28", amount_minor: 900, kind: "depreciation", state: "posted", entry_id: ID },
  { seq: 3, period: "2025-03", due_date: "2025-03-31", amount_minor: 900, kind: "depreciation", state: "planned", entry_id: null },
];

Deno.test("FLOW-1452: get_fixed_asset drops the flat disposal fields and a row's seq, period and kind", async () => {
  const disposal = { disposed_on: "2025-03-20", kind: "retired", proceeds_minor: null, gain_minor: null };
  for (const [asset, shown] of [[ACTIVE, null], [DISPOSED, disposal]] as const) {
    const old = { ...asset, rows: ROWS, disposal: shown };
    assertEquals(await read("get_fixed_asset", { asset_id: ID }, old), {
      ...without(old, ...TRIO),
      rows: ROWS.map((row) => without(row, "seq", "period", "kind")),
    });
    assertEquals(await read("get_fixed_asset", { asset_id: ID, rows: "none" }, { ...asset, disposal: shown }), without({ ...asset, disposal: shown }, ...TRIO));
    assertEquals(await read("get_fixed_asset", { asset_id: ID, rows: "all" }, old), {
      ...without(old, ...TRIO),
      rows: ROWS.map((row) => without(row, "seq", "period", "kind")),
    });
  }
});

Deno.test("FLOW-1452: get_fixed_asset rows planned: a row is its due date and amount", async () => {
  const old = { ...ACTIVE, rows: [ROWS[2]], disposal: null };
  assertEquals(await read("get_fixed_asset", { asset_id: ID, rows: "planned" }, old), {
    ...without(old, ...TRIO),
    rows: [{ due_date: "2025-03-31", amount_minor: 900 }],
  });
});

Deno.test("FLOW-1452: list_fixed_assets keeps a disposed asset's disposal fields, nulls and all", async () => {
  const sold = { ...DISPOSED, disposal_kind: "sold", disposal_proceeds_minor: 12_000 };
  assertEquals(await read("list_fixed_assets", {}, { assets: [ACTIVE, DISPOSED, sold] }), {
    assets: [without(ACTIVE, ...TRIO), DISPOSED, sold],
  });
});

const LINE = { transaction_id: ID, cash_date: "2026-03-02", amount_minor: -500, description: "Example fee", cleared: false };
const LEG = { ...LINE, transfer: true };
const CHANGED = [{ transaction_id: ID, cleared_amount_minor: -500, amount_minor: -600, removed: false }];
const REC = {
  reconciliation_id: ID,
  bank_account_id: "acct-1",
  currency: "USD",
  statement_date: "2026-03-31",
  status: "open",
  opening_balance_minor: 0,
  cleared_minor: 0,
  cleared_count: 0,
  ending_balance_minor: -500,
  difference_minor: 500,
  finished_at: null,
  finished_by_name: null,
  changed_since: [] as unknown[],
  created_at: "2026-04-01T10:00:00+00:00",
  lines: [LINE, LEG],
  lines_truncated: true,
};
const HEADER = [
  "bank_account_id",
  "currency",
  "statement_date",
  "opening_balance_minor",
  "cleared_minor",
  "cleared_count",
  "ending_balance_minor",
  "difference_minor",
  "finished_at",
  "finished_by_name",
  "created_at",
];

Deno.test("FLOW-1452: get_reconciliation drops cleared only under uncleared_only", async () => {
  const args = { reconciliation_id: ID };
  for (const plain of [args, { ...args, uncleared_only: false }, { ...args, offset: 0 }]) {
    assertEquals(await read("get_reconciliation", plain, REC), REC);
  }
  assertEquals(await read("get_reconciliation", { ...args, uncleared_only: true }, REC), {
    ...REC,
    lines: [without(LINE, "cleared"), without(LEG, "cleared")],
  });
});

Deno.test("FLOW-1452: a later page of get_reconciliation keeps the id, status, paging and any changed_since", async () => {
  const args = { reconciliation_id: ID, offset: 2 };
  assertEquals(await read("get_reconciliation", args, REC), without(REC, ...HEADER, "changed_since"));
  const moved = { ...REC, changed_since: CHANGED };
  assertEquals(await read("get_reconciliation", args, moved), without(moved, ...HEADER));
  const finished = { ...REC, status: "finished" };
  assertEquals(await read("get_reconciliation", args, finished), without(finished, ...HEADER, "changed_since"));
  assertEquals(await read("get_reconciliation", { ...args, uncleared_only: true }, REC), {
    ...without(REC, ...HEADER, "changed_since"),
    lines: [without(LINE, "cleared"), without(LEG, "cleared")],
  });
});

Deno.test("FLOW-1452: get_record_history drops transaction_id and sealed; the audit log keeps sealed", async () => {
  const entry = { id: 7, entity: "transactions", entity_id: ID, new_values: { sealed: "kept" }, sealed: true, chain_seq: 3 };
  const open = { ...entry, id: 8, sealed: false, chain_seq: null };
  const old = { transaction_id: ID, entries: [entry, open], truncated: false };
  assertEquals(await read("get_record_history", { transaction_id: ID }, old), {
    ...without(old, "transaction_id"),
    entries: [without(entry, "sealed"), without(open, "sealed")],
  });
  const log = { entries: [entry, open], has_more: false, limit: 50, offset: 0 };
  assertEquals(await read("get_audit_log", {}, log), log);
  assertEquals(await read("get_changes_after_close", {}, log), log);
});

// ---- set_loan_payment: what the database echoes, and what the tool adds.
async function setPayment(
  input: Record<string, unknown>,
  note: string | null,
  escrowMinor: number | null,
  date = "2026-05-01",
  sentMinor: number | null = escrowMinor,
) {
  const data = {
    id: ID,
    change_id: ID,
    loan_id: LOAN,
    effective_date: date,
    escrow_minor: escrowMinor,
    note,
    previous_escrow_minor: 20_000,
    undo_kind: "loan_payment",
  };
  const loan = {
    id: LOAN,
    name: "Example loan",
    currency: "USD",
    loan_kind: "amortizing",
    principal_minor: 12_000_000,
    annual_rate_ppm: 60_000,
    term_months: 240,
    start_date: "2026-01-01",
    payment_minor: 105_972,
    escrow_minor: 20_000,
    rates: [],
    escrow_changes: [],
    index_rates: [],
    balance_minor: 12_000_000,
    flagged_parts: 0,
    project_id: null,
    closed_on: null,
  };
  const { calls, rpc } = rpcOf((name) => ({ status: 200, json: name === "mcp_set_loan_payment" ? { ok: true, data } : [loan] }));
  const result = await callTool(
    "set_loan_payment",
    { idempotency_key: "lp-1", loan_id: LOAN, effective_date: date, ...input },
    ["write"],
    rpc,
  );
  const answer = dataOf(result) as Record<string, unknown>;
  assertEquals(calls.at(-1)?.body.p_escrow_minor, sentMinor);
  const { payment_minor, principal_interest_minor, ...stored } = answer;
  return { data, stored, payment_minor, principal_interest_minor };
}

Deno.test("FLOW-1452: set_loan_payment leaves out what repeats the arguments", async () => {
  for (
    const [input, note, escrow] of [
      [{ escrow: "300.00" }, null, 30_000],
      [{ escrow: 300, note: "Example letter" }, "Example letter", 30_000],
      [{ escrow: "1,300.50", note: null }, null, 130_050],
      [{ escrow: "300.1000" }, null, 30_010],
      [{ escrow: null }, null, null],
      [{ escrow: 0 }, null, 0],
      [{ escrow: "0.00" }, null, 0],
    ] as const
  ) {
    const { data, stored } = await setPayment(input, note, escrow);
    assertEquals(stored, without(data, "loan_id", "effective_date", "escrow_minor", "note"), JSON.stringify(input));
  }
});

Deno.test("FLOW-1452: set_loan_payment keeps an escrow or note that is not what was sent", async () => {
  // The escrow worked out from the payment.
  const derived = await setPayment({ payment: "1332.80" }, null, 47_308);
  assertEquals(derived.stored, without(derived.data, "loan_id", "effective_date", "note"));
  assertEquals((derived.payment_minor as number) - (derived.principal_interest_minor as number), 47_308);
  // An amount with more than two decimals is rounded.
  const rounded = await setPayment({ escrow: "300.005" }, null, 30_000);
  assertEquals(rounded.stored, without(rounded.data, "loan_id", "effective_date", "note"));
  // A note trimmed, and a blank note kept as none.
  const trimmed = await setPayment({ escrow: "300", note: " Example letter " }, "Example letter", 30_000);
  assertEquals(trimmed.stored, without(trimmed.data, "loan_id", "effective_date", "escrow_minor"));
  const blank = await setPayment({ escrow: "300", note: "  " }, null, 30_000);
  assertEquals(blank.stored, without(blank.data, "loan_id", "effective_date", "escrow_minor"));
  // The text is unambiguous, but the stored escrow is not that amount.
  const drifted = await setPayment({ escrow: "300.00" }, null, 29_999, "2026-05-01", 30_000);
  assertEquals(drifted.stored, without(drifted.data, "loan_id", "effective_date", "note"));
});

Deno.test("FLOW-1452: set_loan_payment keeps an escrow that may have been read otherwise than written", async () => {
  // A row is due on or after 2026-05-01 and none after 2060-05-01, where the answer has no other amount to show it.
  for (const [date, due] of [["2026-05-01", true], ["2060-05-01", false]] as const) {
    for (
      const [sent, stored] of [
        ["300,00", 3_000_000],
        ["12,5", 12_500],
        ["1 234.50", 123_450],
        ["0,500", 50_000],
      ] as const
    ) {
      const kept = await setPayment({ escrow: sent }, null, stored, date);
      assertEquals(kept.stored, without(kept.data, "loan_id", "effective_date", "note"), `${sent} ${date}`);
      assertEquals(kept.payment_minor != null, due);
    }
    for (const [sent, stored] of [["1,234.50", 123_450], [" 300.50 ", 30_050]] as const) {
      const echo = await setPayment({ escrow: sent }, null, stored, date);
      assertEquals(echo.stored, without(echo.data, "loan_id", "effective_date", "escrow_minor", "note"), `${sent} ${date}`);
    }
  }
});

Deno.test("FLOW-1452: the descriptions say what the answers leave out", () => {
  const text = new Map(toolsFor(["read", "write"]).map((tool) => [tool.name, tool.description]));
  for (
    const [name, words] of [
      ["list_fixed_assets", "A disposed asset also has disposed_on"],
      ["get_fixed_asset", "each with due_date and amount_minor alone"],
      ["get_reconciliation", "A later page (offset above 0) carries only reconciliation_id, status"],
      ["get_record_history", "without sealed"],
      ["set_loan_payment", "escrow_minor comes back when"],
    ] as const
  ) {
    assertStringIncludes(text.get(name) ?? "", words);
  }
  const history = text.get("get_record_history") ?? "";
  assertEquals(history.includes("transaction_id, entries[]"), false);
  assertEquals((text.get("get_fixed_asset") ?? "").includes("period YYYY-MM"), false);
  assertEquals((text.get("set_loan_payment") ?? "").includes("loan_id, effective_date, escrow_minor, note, previous"), false);
});
