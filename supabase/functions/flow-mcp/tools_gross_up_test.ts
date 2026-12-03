// Flow MCP tests for gross-up split parts (FLOW-946, decision 0206). Fixtures: tools_test_support.ts.
import { assertEquals } from "jsr:@std/assert@1";
import { callTool } from "./tools.ts";
import { CATEGORY, INCOME_CATEGORY, PROJECT, rpcOf, TXN } from "./tools_test_support.ts";

const SAVED = { status: 200, json: { ok: true, data: { transaction_id: TXN, parts: [], undo_kind: "line_split", id: TXN } } };

Deno.test("split_line takes a normal and a gross-up part on the same category and project (FLOW-949)", async () => {
  const { calls, rpc } = rpcOf(() => SAVED);
  // A payment: Build, a 249.48 Taxes cost and an 850.77 Taxes contra credit, both on one project.
  const parts = [
    { category_id: INCOME_CATEGORY, project_id: PROJECT, amount_minor: 200000 },
    { category_id: CATEGORY, project_id: PROJECT, amount_minor: 24948 },
    { category_id: CATEGORY, project_id: PROJECT, amount_minor: 85077, gross_up: true },
  ];
  const res = await callTool("split_line", { idempotency_key: "sp-1", transaction_id: TXN, parts }, ["write"], rpc);
  assertEquals(res.isError, false);
  assertEquals(calls[0]?.body.p_parts, parts);
});

Deno.test("split_line names the rule that failed in detail, and keeps message validation (FLOW-949)", async () => {
  const { calls, rpc } = rpcOf(() => SAVED);
  const refusal = async (parts: unknown[]) => {
    const res = await callTool("split_line", { idempotency_key: "sp-2", transaction_id: TXN, parts }, ["write"], rpc);
    assertEquals(res.isError, true);
    return res.structuredContent.ok ? null : res.structuredContent.error;
  };
  assertEquals((await refusal([
    { category_id: CATEGORY, amount_minor: 100, memo: "   " },
    { category_id: CATEGORY, amount_minor: 200 },
  ]))?.detail?.startsWith("parts.0.memo: "), true);
  assertEquals((await refusal([
    { category_id: CATEGORY, amount_minor: 100, memo: "x".repeat(201) },
    { category_id: CATEGORY, amount_minor: 200 },
  ]))?.detail?.startsWith("parts.0.memo: "), true);
  assertEquals((await refusal([
    { category_id: INCOME_CATEGORY, amount_minor: 900 },
    { category_id: CATEGORY, project_id: PROJECT, percent: 3, gross_up: true },
  ]))?.detail, "parts.1: gross_up requires amount_minor");
  assertEquals((await refusal([
    { category_id: INCOME_CATEGORY, amount_minor: 900 },
    { category_id: CATEGORY, project_id: PROJECT, amount_minor: 30, effect: "contra" },
  ]))?.detail, "parts.1: effect only on a gross_up part");
  assertEquals((await refusal([
    { category_id: INCOME_CATEGORY, amount_minor: 900, percent: 10 },
    { category_id: CATEGORY, amount_minor: 30 },
  ]))?.detail, "parts.0: a part gives exactly one of amount_minor, percent or rest");
  assertEquals((await refusal([{ amount_minor: 900 }, { category_id: CATEGORY, rest: true }]))?.detail,
    "parts.0: category_id is required unless rest");
  assertEquals((await refusal([{ category_id: CATEGORY, amount_minor: 900 }]))?.detail, "parts must be none or 2 to 50");
  assertEquals((await refusal([{ rest: true }, { category_id: CATEGORY, rest: true }]))?.detail, "at most one rest part");
  assertEquals(calls.length, 0);
});

Deno.test("split_line takes parts that repeat a category and project, each with a memo (FLOW-1360)", async () => {
  const { calls, rpc } = rpcOf(() => SAVED);
  // A deposit: rent and a late fee on one income category and project, and a fee refund (a reversal).
  const parts = [
    { category_id: INCOME_CATEGORY, project_id: PROJECT, amount_minor: 72900, memo: "Rent, month 6" },
    { category_id: INCOME_CATEGORY, project_id: PROJECT, amount_minor: 8500, memo: "  Late fee  " },
    { category_id: CATEGORY, project_id: PROJECT, amount_minor: 250, memo: null },
  ];
  const res = await callTool("split_line", { idempotency_key: "sp-memo", transaction_id: TXN, parts }, ["write"], rpc);
  assertEquals(res.isError, false);
  const { memo: _none, ...third } = parts[2];
  assertEquals(calls[0]?.body.p_parts, [parts[0], { ...parts[1], memo: "Late fee" }, third]);
});

Deno.test("assign_expenses names a parts row's failing rule in detail (FLOW-949)", async () => {
  const { calls, rpc } = rpcOf(() => SAVED);
  const res = await callTool("assign_expenses", {
    idempotency_key: "sp-batch",
    items: [{
      transaction_id: TXN,
      parts: [{ category_id: CATEGORY, project_id: PROJECT, amount_minor: 100 }],
    }],
  }, ["write"], rpc);
  assertEquals(res.structuredContent, {
    ok: false,
    error: { code: "validation", message: "validation", detail: "items.0.parts: parts must be none or 2 to 50" },
  });
  assertEquals(calls.length, 0);
});

Deno.test("get_expense returns a gross_up split part with its derived effect", async () => {
  // A gross-up deposit: gross proceeds (+income) and a real closing cost (expense, NORMAL), plus a
  // contra credit on an income category (effect 'contra'). get_line_split reports the effect; the
  // MCP passes it straight through (FLOW-947, 0207).
  const parts = [
    { category_id: INCOME_CATEGORY, amount_minor: 100000 },
    { category_id: CATEGORY, project_id: PROJECT, amount_minor: 3000, gross_up: true, effect: "normal" },
    { category_id: INCOME_CATEGORY, project_id: PROJECT, amount_minor: 2000, gross_up: true, effect: "contra" },
  ];
  const rpc = (name: string) =>
    Promise.resolve(
      name === "get_transaction"
        ? { status: 200, json: { id: TXN, amount_net: 95000 } }
        : name === "get_line_split"
        ? { status: 200, json: { currency: "USD", line_minor: 95000, parts, parts_match: true } }
        : name === "get_loan_split"
        ? { status: 200, json: null }
        : name === "get_line_meta"
        ? { status: 200, json: [] }
        : { status: 500, json: null },
    );
  const res = await callTool("get_expense", { transaction_id: TXN }, ["read"], rpc);
  assertEquals(res.isError, false);
  if (res.structuredContent.ok) {
    const line = res.structuredContent.data as { line_split: { parts_match: boolean; parts: typeof parts } };
    assertEquals(line.line_split.parts_match, true);
    assertEquals(line.line_split.parts[0].gross_up, undefined);
    assertEquals(line.line_split.parts[1].gross_up, true);
    assertEquals(line.line_split.parts[1].effect, "normal");
    assertEquals(line.line_split.parts[2].effect, "contra");
  }
});

Deno.test("get_expense reads a split line's parts from get_transaction, with no get_line_split (FLOW-1393)", async () => {
  // get_transaction carries line_split {parts, parts_match} (FLOW-1377). get_expense takes it, with the line's
  // currency and size from the same row, so the output keeps its bytes and the parts are built once.
  const parts = [
    { category_id: CATEGORY, project_id: PROJECT, project_name: "Oak", amount_minor: 10000, memo: "First half" },
    { category_id: CATEGORY, amount_minor: 40000, rest: true },
  ];
  const seen: string[] = [];
  const rpc = (name: string) => {
    seen.push(name);
    return Promise.resolve(
      name === "get_transaction"
        ? { status: 200, json: { id: TXN, direction: "expense", currency: "USD", amount_net: -50000, line_split: { parts, parts_match: true }, loan_split: null } }
        : name === "get_line_meta"
        ? { status: 200, json: [] }
        : { status: 500, json: null },
    );
  };
  const res = await callTool("get_expense", { transaction_id: TXN }, ["read"], rpc);
  assertEquals(res.isError, false);
  assertEquals(seen.includes("get_line_split"), false);
  assertEquals(seen.filter((name) => name === "get_transaction").length, 1);
  if (res.structuredContent.ok) {
    const data = res.structuredContent.data as { line_split: unknown };
    // The bytes get_line_split gives: its keys in jsonb order, transaction_id left out.
    assertEquals(
      JSON.stringify(data.line_split),
      JSON.stringify({ parts, currency: "USD", line_minor: 50000, parts_match: true }),
    );
  }
});

Deno.test("get_expense keeps a carried split's mismatch and moves the old shares aside (FLOW-1393)", async () => {
  // Production sends line_split on get_transaction. The parts replace the percent shares from before the
  // split, a mismatch stays a mismatch, and a missing currency is ILS. The parts are not read again.
  const parts = [
    { category_id: CATEGORY, amount_minor: 10000 },
    { category_id: CATEGORY, amount_minor: 40000, rest: true },
  ];
  const share = { project_id: PROJECT, percent: 100 };
  const seen: string[] = [];
  const rpc = (name: string) => {
    seen.push(name);
    return Promise.resolve(
      name === "get_transaction"
        ? { status: 200, json: { id: TXN, direction: "expense", amount_net: -50000, allocations: [share], line_split: { parts, parts_match: false }, loan_split: null } }
        : name === "get_line_meta"
        ? { status: 200, json: [] }
        : { status: 500, json: null },
    );
  };
  const res = await callTool("get_expense", { transaction_id: TXN }, ["read"], rpc);
  assertEquals(res.isError, false);
  assertEquals(seen.includes("get_line_split"), false);
  if (res.structuredContent.ok) {
    const data = res.structuredContent.data as { allocations: unknown; allocations_superseded: unknown; line_split: unknown };
    assertEquals(data.allocations, []);
    assertEquals(data.allocations_superseded, [share]);
    assertEquals(data.line_split, { parts, currency: "ILS", line_minor: 50000, parts_match: false });
  }
});

Deno.test("get_expense refuses when the fallback parts read fails, so a split line never looks whole (FLOW-1393)", async () => {
  // No line_split key: the parts still come from get_line_split. A refused read fails the expense. The loan
  // split is already on the row, so only the parts read can be what refused.
  const seen: string[] = [];
  const rpc = (name: string) => {
    seen.push(name);
    return Promise.resolve(
      name === "get_transaction"
        ? { status: 200, json: { id: TXN, direction: "expense", amount_net: -50000, loan_split: null } }
        : name === "get_line_meta"
        ? { status: 200, json: [] }
        : { status: 500, json: null },
    );
  };
  const res = await callTool("get_expense", { transaction_id: TXN }, ["read"], rpc);
  assertEquals(res.isError, true);
  if (!res.structuredContent.ok) assertEquals(res.structuredContent.error.code, "refused");
  assertEquals(seen.includes("get_line_split"), true);
  assertEquals(seen.includes("get_loan_split"), false);
});

Deno.test("get_expense leaves an unreadable line_split as null and does not read the parts again (FLOW-1393)", async () => {
  // The key is present and null (the split could not be read). That is not a missing key, so get_line_split
  // is not called, and the old shares stay: they are moved aside only when parts were actually read.
  const share = { project_id: PROJECT, percent: 100 };
  const seen: string[] = [];
  const rpc = (name: string) => {
    seen.push(name);
    return Promise.resolve(
      name === "get_transaction"
        ? { status: 200, json: { id: TXN, direction: "expense", amount_net: -50000, allocations: [share], line_split: null, loan_split: null } }
        : name === "get_line_meta"
        ? { status: 200, json: [] }
        : { status: 500, json: null },
    );
  };
  const res = await callTool("get_expense", { transaction_id: TXN }, ["read"], rpc);
  assertEquals(res.isError, false);
  assertEquals(seen.includes("get_line_split"), false);
  if (res.structuredContent.ok) {
    const data = res.structuredContent.data as { line_split: unknown; allocations: unknown };
    assertEquals(data.line_split, null);
    assertEquals(data.allocations, [share]);
    assertEquals("allocations_superseded" in data, false);
  }
});

Deno.test("get_expense reads an unsplit line's parts with get_line_split, and adds no line_split (FLOW-1393)", async () => {
  // An unsplit line has no line_split key in get_transaction, so the parts are read as before.
  const seen: string[] = [];
  const rpc = (name: string) => {
    seen.push(name);
    return Promise.resolve(
      name === "get_transaction"
        ? { status: 200, json: { id: TXN, direction: "expense", currency: "ILS", amount_net: -50000, loan_split: null } }
        : name === "get_line_split"
        ? { status: 200, json: { transaction_id: TXN, currency: "ILS", line_minor: 50000, parts: [], parts_match: true } }
        : name === "get_line_meta"
        ? { status: 200, json: [] }
        : { status: 500, json: null },
    );
  };
  const res = await callTool("get_expense", { transaction_id: TXN }, ["read"], rpc);
  assertEquals(res.isError, false);
  assertEquals(seen.includes("get_line_split"), true);
  if (res.structuredContent.ok) {
    assertEquals((res.structuredContent.data as { line_split?: unknown }).line_split, undefined);
  }
});
