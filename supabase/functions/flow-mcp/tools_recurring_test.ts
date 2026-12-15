// Flow MCP tools tests: recurring charges (FLOW-415, decision 0172). Invented ids only.
import { assertEquals } from "jsr:@std/assert@1";
import { callTool } from "./tools.ts";
import { PROJECT, rpcOf, TXN } from "./tools_test_support.ts";

Deno.test("get_recurring_changes passes this month's changes through", async () => {
  const changes = [{
    supplier_id: TXN,
    supplier_name: "Example Power",
    amount_minor: -255300,
    typical_amount_minor: -185000,
    change_percent: 38,
  }];
  const { calls, rpc } = rpcOf((name) =>
    name === "recurring_changes"
      ? { status: 200, json: changes }
      : { status: 500, json: null }
  );
  const result = await callTool("get_recurring_changes", {}, ["read"], rpc);
  assertEquals(result.structuredContent, { ok: true, data: { changes } });
  assertEquals(calls, [{ name: "recurring_changes", body: {} }]);
  const failed = await callTool(
    "get_recurring_changes",
    {},
    ["read"],
    () => Promise.resolve({ status: 400, json: null }),
  );
  assertEquals(failed.isError, true);
  if (!failed.structuredContent.ok) {
    assertEquals(failed.structuredContent.error.code, "refused");
  }
  const extra = await callTool("get_recurring_changes", { month: "2026-10" }, [
    "read",
  ], rpc);
  if (!extra.structuredContent.ok) {
    assertEquals(extra.structuredContent.error.code, "validation");
  }
  assertEquals(
    (await callTool("get_recurring_changes", {}, ["write"], rpc)).isError,
    true,
  );
});

Deno.test("get_recurring_changes with project_id reads the project's own changes (FLOW-441)", async () => {
  const changes = [{ project_id: PROJECT, amount_minor: 200000, typical_amount_minor: 100000, change_percent: 100 }];
  const { calls, rpc } = rpcOf((name) =>
    name === "project_recurring_changes"
      ? { status: 200, json: changes }
      : { status: 500, json: null }
  );
  const result = await callTool("get_recurring_changes", { project_id: PROJECT }, ["read"], rpc);
  assertEquals(result.structuredContent, { ok: true, data: { changes } });
  assertEquals(calls, [{ name: "project_recurring_changes", body: { p_project: PROJECT } }]);
  // Another company's project reads as null: refused.
  const other = await callTool("get_recurring_changes", { project_id: PROJECT }, ["read"], () =>
    Promise.resolve({ status: 200, json: null }));
  assertEquals(other.isError, true);
  // A bad id is refused before any read.
  const bad = rpcOf(() => ({ status: 200, json: [] }));
  const invalid = await callTool("get_recurring_changes", { project_id: "nope" }, ["read"], bad.rpc);
  if (!invalid.structuredContent.ok) assertEquals(invalid.structuredContent.error.code, "validation");
  assertEquals(bad.calls, []);
});

Deno.test("get_line_recurring reads one line's switch and refuses a bad id before any read", async () => {
  const state = {
    transaction_id: TXN,
    recurring: true,
    override: null,
    detected: true,
    typical_day: 4,
  };
  const { calls, rpc } = rpcOf((name) =>
    name === "payment_recurring"
      ? { status: 200, json: state }
      : { status: 500, json: null }
  );
  const result = await callTool("get_line_recurring", { transaction_id: TXN }, [
    "read",
  ], rpc);
  assertEquals(result.structuredContent, { ok: true, data: state });
  for (
    const args of [{}, { transaction_id: "not-a-uuid" }, { transaction_id: 7 }]
  ) {
    const bad = await callTool("get_line_recurring", args, ["read"], rpc);
    assertEquals(bad.isError, true);
    if (!bad.structuredContent.ok) {
      assertEquals(bad.structuredContent.error.code, "validation");
    }
  }
  assertEquals(calls, [{ name: "payment_recurring", body: { p_id: TXN } }]);
  // A line of another company: the RPC raises, so the read is refused.
  const missing = await callTool(
    "get_line_recurring",
    { transaction_id: TXN },
    ["read"],
    () => Promise.resolve({ status: 400, json: null }),
  );
  if (!missing.structuredContent.ok) {
    assertEquals(missing.structuredContent.error.code, "refused");
  }
});

Deno.test("set_line_recurring calls its writer, and undo takes line_recurring", async () => {
  const { calls, rpc } = rpcOf(() => ({
    status: 200,
    json: { ok: true, data: { id: TXN, undo_kind: "line_recurring" } },
  }));
  const writes: [string, Record<string, unknown>][] = [
    ["set_line_recurring", {
      idempotency_key: "r-1",
      transaction_id: TXN,
      recurring: false,
    }],
    ["set_line_recurring", {
      idempotency_key: "r-2",
      transaction_id: TXN,
      recurring: null,
    }],
    ["undo", { idempotency_key: "u-1", kind: "line_recurring", id: TXN }],
  ];
  for (const [name, args] of writes) {
    assertEquals(
      (await callTool(name, args, ["write"], rpc)).isError,
      false,
      name,
    );
  }
  assertEquals(calls, [
    {
      name: "mcp_set_line_recurring",
      body: {
        p_idempotency_key: "r-1",
        p_transaction_id: TXN,
        p_recurring: false,
      },
    },
    {
      name: "mcp_set_line_recurring",
      body: {
        p_idempotency_key: "r-2",
        p_transaction_id: TXN,
        p_recurring: null,
      },
    },
    {
      name: "mcp_undo",
      body: { p_idempotency_key: "u-1", p_kind: "line_recurring", p_id: TXN },
    },
  ]);
});

Deno.test("set_line_recurring validates input and refuses read tokens", async () => {
  const { calls, rpc } = rpcOf(() => ({
    status: 200,
    json: { ok: true, data: {} },
  }));
  const denied = await callTool(
    "set_line_recurring",
    { idempotency_key: "k", transaction_id: TXN, recurring: true },
    ["read"],
    rpc,
  );
  if (!denied.structuredContent.ok) {
    assertEquals(denied.structuredContent.error.code, "forbidden");
  }
  for (
    const input of [
      { idempotency_key: "k", transaction_id: TXN },
      { idempotency_key: "k", transaction_id: TXN, recurring: "yes" },
      { idempotency_key: "k", transaction_id: "not-a-uuid", recurring: true },
      { idempotency_key: "", transaction_id: TXN, recurring: true },
      {
        idempotency_key: "k",
        transaction_id: TXN,
        recurring: true,
        supplier_id: TXN,
      },
    ]
  ) {
    const result = await callTool("set_line_recurring", input, ["write"], rpc);
    assertEquals(result.isError, true);
    if (!result.structuredContent.ok) {
      assertEquals(result.structuredContent.error.code, "validation");
    }
  }
  assertEquals(calls.length, 0);
});

Deno.test("get_recurring_this_month passes the month's arrivals through", async () => {
  const arrived = [{ direction: "income", party_name: "Example Tenant", amount_minor: 500000, change_percent: 0, changed: false }];
  const { calls, rpc } = rpcOf((name) => name === "recurring_this_month" ? { status: 200, json: arrived } : { status: 500, json: null });
  assertEquals((await callTool("get_recurring_this_month", {}, ["read"], rpc)).structuredContent, { ok: true, data: { arrived } });
  assertEquals(calls, [{ name: "recurring_this_month", body: {} }]);
  const failed = await callTool("get_recurring_this_month", {}, ["read"], () => Promise.resolve({ status: 200, json: null }));
  if (!failed.structuredContent.ok) assertEquals(failed.structuredContent.error.code, "refused");
});

Deno.test("the charge writers take an optional project_id (decision 0189) and pass it on, lower-cased", async () => {
  const PROJECT = "33333333-3333-4333-8333-333333333333";
  const { calls, rpc } = rpcOf(() => ({ status: 200, json: { ok: true, data: { id: TXN } } }));
  for (
    const [name, args] of [
      ["set_line_recurring", { idempotency_key: "g-1", transaction_id: TXN, recurring: false, project_id: PROJECT.toUpperCase() }],
      ["set_line_pace", { idempotency_key: "g-2", transaction_id: TXN, pace: "year", project_id: PROJECT }],
      ["set_line_usual_amount", { idempotency_key: "g-3", transaction_id: TXN, amount: 564.39, project_id: PROJECT }],
    ] as [string, Record<string, unknown>][]
  ) {
    assertEquals((await callTool(name, args, ["write"], rpc)).isError, false, name);
  }
  for (const name of ["set_line_recurring", "set_line_pace", "set_line_usual_amount"]) {
    const args = { idempotency_key: "k", transaction_id: TXN, recurring: true, pace: "month", amount: 1, project_id: "nope" };
    const keys = name === "set_line_recurring" ? ["recurring"] : name === "set_line_pace" ? ["pace"] : ["amount"];
    const input = Object.fromEntries(Object.entries(args).filter(([key]) => ["idempotency_key", "transaction_id", "project_id", ...keys].includes(key)));
    const result = await callTool(name, input, ["write"], rpc);
    assertEquals(result.isError, true, name);
  }
  assertEquals(calls, [
    { name: "mcp_set_line_recurring", body: { p_idempotency_key: "g-1", p_transaction_id: TXN, p_recurring: false, p_project_id: PROJECT } },
    { name: "mcp_set_line_pace", body: { p_idempotency_key: "g-2", p_transaction_id: TXN, p_pace: "year", p_project_id: PROJECT } },
    { name: "mcp_set_line_usual_amount", body: { p_idempotency_key: "g-3", p_transaction_id: TXN, p_amount_minor: 56439, p_project_id: PROJECT } },
  ]);
});

Deno.test("set_line_pace calls its writer, validates the pace, and undo takes line_pace", async () => {
  const { calls, rpc } = rpcOf(() => ({ status: 200, json: { ok: true, data: { id: TXN, undo_kind: "line_pace" } } }));
  for (
    const [name, args] of [
      ["set_line_pace", { idempotency_key: "p-1", transaction_id: TXN, pace: "quarter" }],
      ["set_line_pace", { idempotency_key: "p-2", transaction_id: TXN, pace: null }],
      ["undo", { idempotency_key: "u-2", kind: "line_pace", id: TXN }],
    ] as [string, Record<string, unknown>][]
  ) {
    assertEquals((await callTool(name, args, ["write"], rpc)).isError, false, name);
  }
  for (
    const input of [
      { idempotency_key: "k", transaction_id: TXN, pace: "weekly" },
      { idempotency_key: "k", transaction_id: TXN },
      { idempotency_key: "k", transaction_id: TXN, pace: 3 },
    ]
  ) {
    const result = await callTool("set_line_pace", input, ["write"], rpc);
    if (!result.structuredContent.ok) assertEquals(result.structuredContent.error.code, "validation");
    assertEquals(result.isError, true);
  }
  assertEquals(calls, [
    { name: "mcp_set_line_pace", body: { p_idempotency_key: "p-1", p_transaction_id: TXN, p_pace: "quarter" } },
    { name: "mcp_set_line_pace", body: { p_idempotency_key: "p-2", p_transaction_id: TXN, p_pace: null } },
    { name: "mcp_undo", body: { p_idempotency_key: "u-2", p_kind: "line_pace", p_id: TXN } },
  ]);
});

Deno.test("set_line_usual_amount takes major units, validates the amount, and undo takes line_amount", async () => {
  const { calls, rpc } = rpcOf(() => ({ status: 200, json: { ok: true, data: { id: TXN, undo_kind: "line_amount" } } }));
  for (
    const [name, args] of [
      ["set_line_usual_amount", { idempotency_key: "a-1", transaction_id: TXN, amount: 1700 }],
      ["set_line_usual_amount", { idempotency_key: "a-2", transaction_id: TXN, amount: "2,500.50" }],
      ["set_line_usual_amount", { idempotency_key: "a-3", transaction_id: TXN, amount: null }],
      ["undo", { idempotency_key: "u-4", kind: "line_amount", id: TXN }],
    ] as [string, Record<string, unknown>][]
  ) {
    assertEquals((await callTool(name, args, ["write"], rpc)).isError, false, name);
  }
  for (
    const input of [
      { idempotency_key: "k", transaction_id: TXN, amount: 0 },
      { idempotency_key: "k", transaction_id: TXN, amount: -5 },
      { idempotency_key: "k", transaction_id: TXN, amount: "abc" },
      { idempotency_key: "k", transaction_id: TXN, amount: 10_000_000_000 },
      { idempotency_key: "k", transaction_id: TXN },
      { idempotency_key: "k", transaction_id: "not-a-uuid", amount: 10 },
      { idempotency_key: "k", transaction_id: TXN, amount: 10, amount_minor: 1000 },
    ]
  ) {
    const result = await callTool("set_line_usual_amount", input, ["write"], rpc);
    if (!result.structuredContent.ok) assertEquals(result.structuredContent.error.code, "validation");
    assertEquals(result.isError, true, JSON.stringify(input));
  }
  assertEquals(calls, [
    { name: "mcp_set_line_usual_amount", body: { p_idempotency_key: "a-1", p_transaction_id: TXN, p_amount_minor: 170000 } },
    { name: "mcp_set_line_usual_amount", body: { p_idempotency_key: "a-2", p_transaction_id: TXN, p_amount_minor: 250050 } },
    { name: "mcp_set_line_usual_amount", body: { p_idempotency_key: "a-3", p_transaction_id: TXN, p_amount_minor: null } },
    { name: "mcp_undo", body: { p_idempotency_key: "u-4", p_kind: "line_amount", p_id: TXN } },
  ]);
});

Deno.test("set_line_end_date passes the date or null, validates it, and undo takes line_end", async () => {
  const { calls, rpc } = rpcOf(() => ({ status: 200, json: { ok: true, data: { id: TXN, undo_kind: "line_end" } } }));
  for (
    const [name, args] of [
      ["set_line_end_date", { idempotency_key: "e-1", transaction_id: TXN, ends_on: "2027-03-31" }],
      ["set_line_end_date", { idempotency_key: "e-2", transaction_id: TXN, ends_on: null, project_id: PROJECT }],
      ["undo", { idempotency_key: "u-5", kind: "line_end", id: TXN }],
    ] as [string, Record<string, unknown>][]
  ) {
    assertEquals((await callTool(name, args, ["write"], rpc)).isError, false, name);
  }
  for (
    const input of [
      { idempotency_key: "k", transaction_id: TXN, ends_on: "31/03/2027" },
      { idempotency_key: "k", transaction_id: TXN, ends_on: "2027-03" },
      // FLOW-869: a day the calendar does not have.
      { idempotency_key: "k", transaction_id: TXN, ends_on: "2027-02-30" },
      { idempotency_key: "k", transaction_id: TXN, ends_on: "2027-13-01" },
      { idempotency_key: "k", transaction_id: TXN },
      { idempotency_key: "k", transaction_id: "not-a-uuid", ends_on: "2027-03-31" },
      { idempotency_key: "k", transaction_id: TXN, ends_on: "2027-03-31", end: "2027-03-31" },
    ]
  ) {
    const result = await callTool("set_line_end_date", input, ["write"], rpc);
    if (!result.structuredContent.ok) assertEquals(result.structuredContent.error.code, "validation");
    assertEquals(result.isError, true, JSON.stringify(input));
  }
  assertEquals(calls, [
    { name: "mcp_set_line_end_date", body: { p_idempotency_key: "e-1", p_transaction_id: TXN, p_ends_on: "2027-03-31" } },
    { name: "mcp_set_line_end_date", body: { p_idempotency_key: "e-2", p_transaction_id: TXN, p_ends_on: null, p_project_id: PROJECT } },
    { name: "mcp_undo", body: { p_idempotency_key: "u-5", p_kind: "line_end", p_id: TXN } },
  ]);
});

Deno.test("answer_recurring_match calls its writer, validates the pair, and undo takes recurring_match", async () => {
  const OTHER = "22222222-2222-4222-8222-222222222222";
  const { calls, rpc } = rpcOf(() => ({ status: 200, json: { ok: true, data: { id: OTHER, undo_kind: "recurring_match" } } }));
  for (
    const [name, args] of [
      ["answer_recurring_match", { idempotency_key: "m-1", direction: "expense", party_id: TXN, match_party_id: OTHER, same: true }],
      ["answer_recurring_match", { idempotency_key: "m-2", direction: "income", party_id: TXN, match_party_id: OTHER, same: null }],
      ["undo", { idempotency_key: "u-3", kind: "recurring_match", id: OTHER }],
    ] as [string, Record<string, unknown>][]
  ) {
    assertEquals((await callTool(name, args, ["write"], rpc)).isError, false, name);
  }
  for (
    const input of [
      { idempotency_key: "k", direction: "transfer", party_id: TXN, match_party_id: OTHER, same: true },
      { idempotency_key: "k", direction: "expense", party_id: TXN, same: true },
      { idempotency_key: "k", direction: "expense", party_id: TXN, match_party_id: OTHER, same: "yes" },
    ]
  ) {
    const result = await callTool("answer_recurring_match", input, ["write"], rpc);
    if (!result.structuredContent.ok) assertEquals(result.structuredContent.error.code, "validation");
    assertEquals(result.isError, true);
  }
  assertEquals(calls, [
    {
      name: "mcp_answer_recurring_match",
      body: { p_idempotency_key: "m-1", p_direction: "expense", p_party_id: TXN, p_match_party_id: OTHER, p_same: true },
    },
    {
      name: "mcp_answer_recurring_match",
      body: { p_idempotency_key: "m-2", p_direction: "income", p_party_id: TXN, p_match_party_id: OTHER, p_same: null },
    },
    { name: "mcp_undo", body: { p_idempotency_key: "u-3", p_kind: "recurring_match", p_id: OTHER } },
  ]);
});

Deno.test("answer_recurring_handover calls its writer, validates the charge and the pair, and undo takes recurring_handover", async () => {
  const NEW = "22222222-2222-4222-8222-222222222222";
  const WRITE = "66666666-6666-4666-8666-666666666666";
  const charge = { direction: "expense", party_id: TXN, currency: "ILS", project_id: PROJECT, to_party_id: NEW };
  const { calls, rpc } = rpcOf(() => ({ status: 200, json: { ok: true, data: { id: WRITE, write_id: WRITE, undo_kind: "recurring_handover" } } }));
  for (
    const [name, args] of [
      ["answer_recurring_handover", { idempotency_key: "h-1", ...charge, same: true }],
      ["answer_recurring_handover", { idempotency_key: "h-2", ...charge, direction: "income", same: false }],
      ["answer_recurring_handover", { idempotency_key: "h-3", ...charge, same: null }],
      ["undo", { idempotency_key: "u-4", kind: "recurring_handover", id: WRITE }],
    ] as [string, Record<string, unknown>][]
  ) {
    const result = await callTool(name, args, ["write"], rpc);
    assertEquals(result.isError, false, name);
  }
  for (
    const input of [
      { idempotency_key: "k", ...charge, direction: "transfer", same: true },
      { idempotency_key: "k", ...charge, to_party_id: TXN, same: true },
      { idempotency_key: "k", ...charge, project_id: null, same: true },
      { idempotency_key: "k", ...charge, currency: "ils", same: true },
      { idempotency_key: "k", ...charge, same: "yes" },
      { idempotency_key: "k", ...charge },
      { idempotency_key: "k", ...charge, same: true, match_party_id: NEW },
    ]
  ) {
    const result = await callTool("answer_recurring_handover", input, ["write"], rpc);
    if (!result.structuredContent.ok) assertEquals(result.structuredContent.error.code, "validation");
    assertEquals(result.isError, true);
  }
  const body = { p_direction: "expense", p_party_id: TXN, p_currency: "ILS", p_project_id: PROJECT, p_to_party_id: NEW };
  assertEquals(calls, [
    { name: "mcp_answer_recurring_handover", body: { p_idempotency_key: "h-1", ...body, p_same: true } },
    { name: "mcp_answer_recurring_handover", body: { p_idempotency_key: "h-2", ...body, p_direction: "income", p_same: false } },
    { name: "mcp_answer_recurring_handover", body: { p_idempotency_key: "h-3", ...body, p_same: null } },
    { name: "mcp_undo", body: { p_idempotency_key: "u-4", p_kind: "recurring_handover", p_id: WRITE } },
  ]);

  const refused = await callTool("answer_recurring_handover", { idempotency_key: "h-4", ...charge, same: true }, ["write"], () => Promise.resolve({ status: 400, json: null }));
  assertEquals(refused.isError, true);
  if (!refused.structuredContent.ok) assertEquals(refused.structuredContent.error.code, "refused");
  const readOnly = await callTool("answer_recurring_handover", { idempotency_key: "h-5", ...charge, same: true }, ["read"], rpc);
  assertEquals(readOnly.isError, true);
  assertEquals(calls.length, 4);
});

Deno.test("reassign_recurring_charge calls its writer with a project or a category, and undo_batch takes it back", async () => {
  const PROJECT = "33333333-3333-4333-8333-333333333333";
  const BATCH = "44444444-4444-4444-8444-444444444444";
  const CATEGORY = "55555555-5555-4555-8555-555555555555";
  const { calls, rpc } = rpcOf(() => ({ status: 200, json: { ok: true, data: { batch_key: BATCH, changed: 3, skipped: 0, split: false, results: [] } } }));
  for (
    const [name, args] of [
      ["reassign_recurring_charge", { idempotency_key: "c-1", direction: "expense", party_id: TXN, currency: "USD", project_id: PROJECT }],
      ["reassign_recurring_charge", { idempotency_key: "c-2", direction: "income", party_id: TXN, currency: "ILS", charge_project_id: PROJECT, category_id: CATEGORY }],
      ["undo_batch", { idempotency_key: "u-c", batch_key: BATCH }],
    ] as [string, Record<string, unknown>][]
  ) {
    assertEquals((await callTool(name, args, ["write"], rpc)).isError, false, name);
  }
  for (
    const input of [
      { idempotency_key: "k", direction: "expense", party_id: TXN, currency: "USD" },
      { idempotency_key: "k", direction: "transfer", party_id: TXN, currency: "USD", project_id: PROJECT },
      { idempotency_key: "k", direction: "expense", party_id: TXN, currency: "usd", project_id: PROJECT },
      { idempotency_key: "k", direction: "expense", party_id: "water", currency: "USD", project_id: PROJECT },
    ]
  ) {
    const result = await callTool("reassign_recurring_charge", input, ["write"], rpc);
    if (!result.structuredContent.ok) assertEquals(result.structuredContent.error.code, "validation");
    assertEquals(result.isError, true);
  }
  assertEquals(calls, [
    {
      name: "mcp_reassign_recurring_charge",
      body: {
        p_idempotency_key: "c-1", p_direction: "expense", p_party_id: TXN, p_currency: "USD",
        p_charge_project_id: null, p_project_id: PROJECT, p_category_id: null,
      },
    },
    {
      name: "mcp_reassign_recurring_charge",
      body: {
        p_idempotency_key: "c-2", p_direction: "income", p_party_id: TXN, p_currency: "ILS",
        p_charge_project_id: PROJECT, p_project_id: null, p_category_id: CATEGORY,
      },
    },
    { name: "mcp_undo_batch", body: { p_idempotency_key: "u-c", p_batch_key: BATCH } },
  ]);
});

Deno.test("get_recurring_schedule takes no arguments and passes the SQL rows through", async () => {
  const calls: Array<[string, unknown]> = [];
  const rpc = (name: string, body: unknown) => {
    calls.push([name, body]);
    return Promise.resolve({ status: 200, json: [{ party_name: "שכירות", state: "late" }] });
  };
  const result = await callTool("get_recurring_schedule", {}, ["read"], rpc);
  assertEquals(result.structuredContent, { ok: true, data: { schedule: [{ party_name: "שכירות", state: "late" }] } });
  assertEquals(calls, [["recurring_schedule", {}]]);
  assertEquals((await callTool("get_recurring_schedule", { today: "2026-01-01" }, ["read"], rpc)).isError, true);
  assertEquals((await callTool("get_recurring_schedule", {}, ["read"], () => Promise.resolve({ status: 200, json: {} }))).isError, true);
  assertEquals((await callTool("get_recurring_schedule", {}, ["write"], rpc)).isError, true);
});

Deno.test("list_recurring_amount_changes passes the month's changes through (FLOW-1436)", async () => {
  const changes = [{ direction: "expense", party_name: "Example Servicing", difference_minor: 24000, changed_part: "escrow" }];
  const { calls, rpc } = rpcOf((name) => name === "recurring_amount_changes" ? { status: 200, json: changes } : { status: 500, json: null });
  assertEquals((await callTool("list_recurring_amount_changes", {}, ["read"], rpc)).structuredContent, { ok: true, data: { changes, has_more: false } });
  assertEquals(calls, [{ name: "recurring_amount_changes", body: {} }]);
  const failed = await callTool("list_recurring_amount_changes", {}, ["read"], () => Promise.resolve({ status: 200, json: null }));
  assertEquals(failed.structuredContent.ok, false, "a non-array answer is refused, not passed through");
  if (!failed.structuredContent.ok) assertEquals(failed.structuredContent.error.code, "refused");
  const extra = await callTool("list_recurring_amount_changes", { today: "2026-12-09" }, ["read"], rpc);
  assertEquals(extra.structuredContent.ok, false, "an argument the tool does not take is refused");
  if (!extra.structuredContent.ok) assertEquals(extra.structuredContent.error.code, "validation");
});

Deno.test("list_recurring_amount_changes lists at most 500 changes and says has_more past them (FLOW-876)", async () => {
  const many = Array.from({ length: 501 }, (_, i) => ({ direction: "expense", party_name: `Example ${i}`, difference_minor: 1000 - i }));
  const result = await callTool("list_recurring_amount_changes", {}, ["read"], () => Promise.resolve({ status: 200, json: many }));
  assertEquals(result.structuredContent, { ok: true, data: { changes: many.slice(0, 500), has_more: true } });
  const exact = await callTool("list_recurring_amount_changes", {}, ["read"], () => Promise.resolve({ status: 200, json: many.slice(0, 500) }));
  assertEquals(exact.structuredContent, { ok: true, data: { changes: many.slice(0, 500), has_more: false } });
});
