// Flow MCP tools tests: a loan's escrow and payment from an effective date (FLOW-1435). Invented ids and amounts.
import { assertEquals, assertStringIncludes } from "jsr:@std/assert@1";
import { callTool, toolsFor } from "./tools.ts";
import { DEMAND_LOAN, LOAN, rpcOf } from "./tools_test_support.ts";
import { TOOL_GROUPS } from "./tools_guide_data.ts";

const WRITE = "44444444-4444-4000-8000-000000001435";
const CHANGE = "55555555-5555-4000-8000-000000001435";

// 12,000.00 at 6% over 12 months: principal and interest 1,032.80, plus 200.00 of escrow.
const LOAN_ROW = {
  id: LOAN,
  name: "Example Mortgage",
  currency: "USD",
  principal_minor: 1_200_000,
  annual_rate_ppm: 60_000,
  term_months: 12,
  start_date: "2026-01-01",
  payment_minor: 123_280,
  escrow_minor: 20_000,
  balance_minor: 1_200_000,
  kind: "amortizing",
  rates: [],
  escrow_changes: [],
};

function written(name: string, body: Record<string, unknown>) {
  if (name === "mcp_list_loans") return { status: 200, json: [LOAN_ROW] };
  return {
    status: 200,
    json: {
      ok: true,
      data: {
        id: WRITE, change_id: CHANGE, loan_id: LOAN, effective_date: body.p_effective_date, escrow_minor: body.p_escrow_minor,
        note: body.p_note, previous_escrow_minor: null, undo_kind: "loan_payment",
      },
    },
  };
}

const call = (input: Record<string, unknown>, rpc: Parameters<typeof callTool>[3]) =>
  callTool("set_loan_payment", { idempotency_key: "lp-1", loan_id: LOAN, effective_date: "2026-05-01", ...input }, ["write"], rpc);

Deno.test("set_loan_payment with an escrow writes it from the date, and returns that row's payment", async () => {
  const { calls, rpc } = rpcOf(written);
  const result = await call({ escrow: "300.00", note: " Escrow analysis " }, rpc);
  assertEquals(result.isError, false);
  assertEquals(calls.map((c) => c.name), ["mcp_list_loans", "mcp_set_loan_payment"]);
  assertEquals(calls[1]?.body, {
    p_idempotency_key: "lp-1", p_loan_id: LOAN, p_effective_date: "2026-05-01", p_escrow_minor: 30_000, p_note: "Escrow analysis",
  });
  if (result.structuredContent.ok) {
    const data = result.structuredContent.data as Record<string, unknown>;
    assertEquals([data.payment_minor, data.principal_interest_minor, data.undo_kind, data.id], [133_280, 103_280, "loan_payment", WRITE]);
  }
});

Deno.test("set_loan_payment with a payment alone sets the escrow to the payment less principal and interest", async () => {
  const { calls, rpc } = rpcOf(written);
  const result = await call({ payment: 1332.8 }, rpc);
  assertEquals(result.isError, false);
  assertEquals(calls[1]?.body.p_escrow_minor, 30_000);
  // A date between two due dates takes the next row's principal and interest.
  const between = await call({ payment: "1,332.80", effective_date: "2026-04-15" }, rpc);
  assertEquals(between.isError, false);
  assertEquals(calls[3]?.body.p_escrow_minor, 30_000);
});

Deno.test("set_loan_payment sends the principal and interest a payment was read against, and passes on the conflict", async () => {
  const { calls, rpc } = rpcOf(written);
  assertEquals((await call({ payment: "1332.80" }, rpc)).isError, false);
  assertEquals(calls[1]?.body.p_principal_interest_minor, 103_280);
  assertEquals((await call({ payment: "1332.80", escrow: "300.00" }, rpc)).isError, false);
  assertEquals(calls[3]?.body.p_principal_interest_minor, 103_280);
  // An escrow alone stands on no principal and interest: none is sent.
  assertEquals((await call({ escrow: "300.00" }, rpc)).isError, false);
  assertEquals("p_principal_interest_minor" in (calls[5]?.body ?? {}), false);
  const moved = rpcOf((name, body) =>
    name === "mcp_set_loan_payment"
      ? { status: 200, json: { ok: false, error: { code: "conflict", message: "the principal and interest due changed: read the loan again" } } }
      : written(name, body)
  );
  const result = await call({ payment: "1332.80" }, moved.rpc);
  assertEquals(result.isError, true);
  if (!result.structuredContent.ok) assertEquals(result.structuredContent.error.code, "conflict");
});

Deno.test("set_loan_payment refuses a payment and escrow that do not fit the schedule's principal and interest", async () => {
  const { calls, rpc } = rpcOf(written);
  const result = await call({ payment: "1332.80", escrow: "250.00" }, rpc);
  assertEquals(result.isError, true);
  if (!result.structuredContent.ok) {
    assertEquals(result.structuredContent.error.code, "validation");
    assertStringIncludes(result.structuredContent.error.message, "1082.8");
    assertStringIncludes(result.structuredContent.error.message, "1032.8");
  }
  const below = await call({ payment: "1000.00" }, rpc);
  assertEquals(below.isError, true);
  const late = await call({ payment: "1332.80", effective_date: "2027-01-01" }, rpc);
  assertEquals(late.isError, true);
  if (!late.structuredContent.ok) assertStringIncludes(late.structuredContent.error.message, "give escrow");
  assertEquals(calls.filter((c) => c.name === "mcp_set_loan_payment").length, 0);
});

Deno.test("set_loan_payment with both a payment and an escrow and no row due then writes the escrow", async () => {
  const { calls, rpc } = rpcOf(written);
  const result = await call({ payment: "1332.80", escrow: "300.00", effective_date: "2027-01-01" }, rpc);
  assertEquals(result.isError, false);
  assertEquals(calls.filter((c) => c.name === "mcp_set_loan_payment").map((c) => c.body.p_escrow_minor), [30_000]);
});

Deno.test("set_loan_payment with escrow null removes the change without reading the loan, and undo takes loan_payment", async () => {
  const { calls, rpc } = rpcOf(written);
  const removed = await call({ escrow: null }, rpc);
  assertEquals(removed.isError, false);
  const undo = await callTool("undo", { idempotency_key: "lp-2", kind: "loan_payment", id: WRITE }, ["write"], rpc);
  assertEquals(undo.isError, false);
  assertEquals(calls, [
    { name: "mcp_set_loan_payment", body: { p_idempotency_key: "lp-1", p_loan_id: LOAN, p_effective_date: "2026-05-01", p_escrow_minor: null, p_note: null } },
    { name: "mcp_undo", body: { p_idempotency_key: "lp-2", p_kind: "loan_payment", p_id: WRITE } },
  ]);
});

Deno.test("set_loan_payment refuses a bad argument before any write, and a demand loan", async () => {
  const { calls, rpc } = rpcOf(written);
  for (
    const input of [
      {},
      { escrow: "-1" },
      { payment: "0" },
      { payment: "1332.80", escrow: null },
      { escrow: null, note: "gone" },
      { escrow: "300", effective_date: "2026-02-30" },
      { escrow: "300", note: "n".repeat(201) },
      { escrow: "300", fees: "1" },
    ]
  ) {
    const result = await call(input, rpc);
    assertEquals(result.isError, true, JSON.stringify(input));
    if (!result.structuredContent.ok) assertEquals(result.structuredContent.error.code, "validation", JSON.stringify(input));
  }
  assertEquals(calls.length, 0);
  const demand = await call({ escrow: "10" }, () => Promise.resolve({ status: 200, json: [DEMAND_LOAN] }));
  assertEquals(demand.isError, true);
  if (!demand.structuredContent.ok) assertEquals(demand.structuredContent.error.message, "a demand loan has no escrow");
  const missing = await call({ escrow: "10" }, () => Promise.resolve({ status: 200, json: [] }));
  if (!missing.structuredContent.ok) assertEquals(missing.structuredContent.error.message, "loan not found");
});

Deno.test("get_loan_schedule and list_loans read the escrow changes", async () => {
  const changed = { ...LOAN_ROW, escrow_changes: [{ id: CHANGE, effective_date: "2026-05-01", escrow_minor: 30_000, note: null }] };
  const rpc = () => Promise.resolve({ status: 200, json: [changed] });
  const schedule = await callTool("get_loan_schedule", { loan_id: LOAN, limit: 12 }, ["read"], rpc);
  if (!schedule.structuredContent.ok) throw new Error("schedule refused");
  const rows = (schedule.structuredContent.data as { rows: Array<{ date: string; escrow_minor: number; payment_minor: number }> }).rows;
  assertEquals(rows.slice(3, 5).map((row) => [row.date, row.escrow_minor, row.payment_minor]), [
    ["2026-04-01", 20_000, 123_280],
    ["2026-05-01", 30_000, 133_280],
  ]);
  const listed = await callTool("list_loans", {}, ["read"], rpc);
  if (!listed.structuredContent.ok) throw new Error("list refused");
  const loan = (listed.structuredContent.data as { loans: Array<Record<string, unknown>> }).loans[0];
  // Today is after 2026-05-01: the escrow in force today, and the payment with it.
  assertEquals([loan?.escrow_minor, loan?.payment_minor], [30_000, 133_280]);
  assertEquals((loan?.escrow_changes as unknown[]).length, 1);
});

Deno.test("the spec names set_loan_payment and its undo, and the guide puts it with the loans", () => {
  const write = toolsFor(["write"]).find((tool) => tool.name === "set_loan_payment");
  assertEquals(Object.keys(write?.inputSchema.properties ?? {}), ["idempotency_key", "loan_id", "effective_date", "payment", "escrow", "note"]);
  for (const words of ["effective_date", "loan_payment", "attached keep their parts"]) assertStringIncludes(write?.description ?? "", words);
  const undo = toolsFor(["write"]).find((tool) => tool.name === "undo");
  assertEquals((undo?.inputSchema.properties as { kind: { enum: string[] } }).kind.enum.includes("loan_payment"), true);
  assertEquals(TOOL_GROUPS.find((group) => group.id === "loans")?.tools.includes("set_loan_payment"), true);
  assertEquals(toolsFor(["read"]).some((tool) => tool.name === "set_loan_payment"), false);
});
