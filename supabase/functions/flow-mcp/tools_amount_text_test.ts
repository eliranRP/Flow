// FLOW-1453: a comma or space in a major-unit amount is a thousands separator or the amount is refused, in every tool
// that reads one.
import { assert, assertEquals, assertStringIncludes } from "jsr:@std/assert@1";
import { callTool } from "./tools.ts";
import { minorFromMajor, minorFromMajorNonNegative, ppmFromPercent, signedPpmFromPercent } from "./tools_args.ts";

const ID = "11111111-1111-4111-8111-111111111111";

// Every spelling accepted before this change that is still accepted, with the value it had.
const ACCEPTED: Array<[number | string, bigint]> = [
  ["300", 30_000n],
  ["007", 700n],
  ["+300", 30_000n],
  [" 300.50 ", 30_050n],
  ["300.5", 30_050n],
  ["300.005", 30_000n],
  ["300.10000", 30_010n],
  ["1234.50", 123_450n],
  ["1,500", 150_000n],
  ["1,234.50", 123_450n],
  ["+1,300.50", 130_050n],
  ["12,345", 1_234_500n],
  ["123,456,789.01", 12_345_678_901n],
  ["1 234.50", 123_450n],
  ["1\u00a0234", 123_400n],
  ["1\u202f234\u202f567", 123_456_700n],
  [300, 30_000n],
  [300.5, 30_050n],
];

const REFUSED_SEPARATORS = [
  "300,00",
  "12,5",
  "0,500",
  "00,500",
  "0300,000",
  "1234,567",
  "1,23,456",
  "1,234,5",
  "300,",
  ",300",
  "1,,234",
  "1.234,50",
  "1,234 567",
  "1 23",
  "300 .50",
  "+ 300",
  "1\n234",
];

Deno.test("FLOW-1453: every accepted spelling reads as before", () => {
  for (const [sent, minor] of ACCEPTED) {
    assertEquals(minorFromMajor(sent, "amount"), minor, String(sent));
    assertEquals(minorFromMajorNonNegative(sent, "amount"), minor, String(sent));
  }
});

Deno.test("FLOW-1453: a misplaced comma or space is refused, naming the argument and asking for a decimal point", () => {
  for (const sent of REFUSED_SEPARATORS) {
    for (const read of [minorFromMajor, minorFromMajorNonNegative]) {
      const result = read(sent, "amount");
      assert(typeof result !== "bigint" && !result.structuredContent.ok, sent);
      assertEquals(result.structuredContent.error.code, "validation", sent);
      assertStringIncludes(result.structuredContent.error.message, "amount: use a decimal point", sent);
    }
  }
});

const PARTS = { interest: "1", escrow: "1", principal: "1" };
const ADD = { idempotency_key: "k", name: "Example", principal: "1000", annual_rate_percent: 6, term_months: 120, start_date: "2026-01-01" };

// Each tool and argument that reads an amount in major units.
const TOOLS: Array<[string, string, (amount: string) => Record<string, unknown>]> = [
  ["add_loan", "principal", (v) => ({ ...ADD, principal: v })],
  ["add_loan", "escrow", (v) => ({ ...ADD, escrow: v })],
  ["add_loan", "payment", (v) => ({ ...ADD, payment: v })],
  ["update_loan", "principal", (v) => ({ idempotency_key: "k", loan_id: ID, principal: v })],
  ["update_loan", "payment", (v) => ({ idempotency_key: "k", loan_id: ID, payment: v })],
  ["update_loan", "escrow", (v) => ({ idempotency_key: "k", loan_id: ID, escrow: v })],
  ["attach_loan_payment", "fees", (v) => ({ idempotency_key: "k", loan_id: ID, transaction_id: ID, fees: v })],
  ...(["interest", "escrow", "principal", "fees"] as const).map((part): [string, string, (v: string) => Record<string, unknown>] => [
    "attach_loan_payment",
    `parts.${part}`,
    (v) => ({ idempotency_key: "k", loan_id: ID, transaction_id: ID, parts: { ...PARTS, [part]: v } }),
  ]),
  ["set_loan_payment", "payment", (v) => ({ idempotency_key: "k", loan_id: ID, effective_date: "2026-05-01", payment: v })],
  ["set_loan_payment", "escrow", (v) => ({ idempotency_key: "k", loan_id: ID, effective_date: "2026-05-01", escrow: v })],
  ["set_line_usual_amount", "amount", (v) => ({ idempotency_key: "k", transaction_id: ID, amount: v })],
  ["search_expenses", "amount", (v) => ({ amount: v })],
  ["search_expenses", "amount_min", (v) => ({ amount_min: v })],
  ["search_expenses", "amount_max", (v) => ({ amount_max: v })],
];

Deno.test("FLOW-1453: each tool refuses a decimal comma before any read or write", async () => {
  for (const [tool, argument, args] of TOOLS) {
    for (const sent of ["300,00", "12,5", "1 23"]) {
      const calls: string[] = [];
      const result = await callTool(tool, args(sent), ["read", "write"], (name) => {
        calls.push(name);
        return Promise.resolve({ status: 200, json: [] });
      });
      const label = `${tool} ${argument} ${sent}`;
      assert(!result.structuredContent.ok, label);
      assertEquals(result.structuredContent.error.code, "validation", label);
      assertStringIncludes(result.structuredContent.error.message, `${argument}: use a decimal point`, label);
      assertEquals(calls, [], label);
    }
  }
});

Deno.test("FLOW-1453: each tool still takes thousands separators", async () => {
  for (const [tool, argument, args] of TOOLS) {
    for (const sent of ["1,234.50", "300.50"]) {
      const result = await callTool(tool, args(sent), ["read", "write"], () => Promise.resolve({ status: 200, json: [] }));
      const message = result.structuredContent.ok ? "" : result.structuredContent.error.message;
      assert(!message.includes("decimal point"), `${tool} ${argument} ${sent}: ${message}`);
    }
  }
});

// A second point used to be cut ("1.234.50" as 1.23). The Arabic mark is the same class of wrong amount.
const REFUSED_MARKS = ["1.234.50", "1.2.3", "300.00.", "300\u066b00"];

Deno.test("an amount with a second point or the Arabic decimal mark is refused", () => {
  for (const sent of REFUSED_MARKS) {
    for (const read of [minorFromMajor, minorFromMajorNonNegative]) {
      const result = read(sent, "amount");
      assert(typeof result !== "bigint" && !result.structuredContent.ok, sent);
      assertEquals(result.structuredContent.error.code, "validation", sent);
    }
  }
});

Deno.test("each amount tool refuses a second point or the Arabic decimal mark before any read or write", async () => {
  for (const [tool, argument, args] of TOOLS) {
    for (const sent of REFUSED_MARKS) {
      const calls: string[] = [];
      const result = await callTool(tool, args(sent), ["read", "write"], (name) => {
        calls.push(name);
        return Promise.resolve({ status: 200, json: [] });
      });
      const label = `${tool} ${argument} ${sent}`;
      assert(!result.structuredContent.ok, label);
      assertEquals(result.structuredContent.error.code, "validation", label);
      assertEquals(calls, [], label);
    }
  }
});

// A percent has no thousands: "6,5" must not become 65, and "6,875" must not become 6875.
const REFUSED_PERCENTS = ["6,5", "6,875", "6.5.5", "1.2.", "6\u066b5"];

Deno.test("a percent with a comma, a second point, or the Arabic decimal mark is refused", () => {
  for (const sent of REFUSED_PERCENTS) {
    for (const read of [ppmFromPercent, signedPpmFromPercent]) {
      const result = read(sent);
      assert(typeof result !== "number" && !result.structuredContent.ok, sent);
      assertEquals(result.structuredContent.error.code, "validation", sent);
    }
  }
  assertEquals(ppmFromPercent("6.875"), 68_750);
  assertEquals(signedPpmFromPercent("-0.75"), -7_500);
});

const PERCENT_TOOLS: Array<[string, string, (rate: string) => Record<string, unknown>]> = [
  ["add_loan", "annual_rate_percent", (v) => ({ ...ADD, annual_rate_percent: v })],
  ["update_loan", "annual_rate_percent", (v) => ({ idempotency_key: "k", loan_id: ID, annual_rate_percent: v })],
  ["set_loan_rate", "annual_rate_percent", (v) => ({ idempotency_key: "k", loan_id: ID, effective_date: "2027-01-01", annual_rate_percent: v })],
  ["set_index_rate", "annual_rate_percent", (v) => ({ idempotency_key: "k", rate_index: "il_prime", effective_date: "2027-01-01", annual_rate_percent: v })],
  ["set_loan_index", "margin_percent", (v) => ({ idempotency_key: "k", loan_id: ID, rate_index: "il_prime", margin_percent: v })],
];

Deno.test("each percent tool refuses a comma or a second point before any read or write", async () => {
  for (const [tool, argument, args] of PERCENT_TOOLS) {
    for (const sent of [...REFUSED_PERCENTS, "-0,75"]) {
      if (argument !== "margin_percent" && sent.startsWith("-")) continue;
      const calls: string[] = [];
      const result = await callTool(tool, args(sent), ["read", "write"], (name) => {
        calls.push(name);
        return Promise.resolve({ status: 200, json: [] });
      });
      const label = `${tool} ${argument} ${sent}`;
      assert(!result.structuredContent.ok, label);
      assertEquals(result.structuredContent.error.code, "validation", label);
      assertEquals(calls, [], label);
    }
  }
});

Deno.test("each percent tool still takes a decimal point", async () => {
  for (const [tool, argument, args] of PERCENT_TOOLS) {
    const sent = argument === "margin_percent" ? "-0.75" : "6.875";
    const calls: string[] = [];
    await callTool(tool, args(sent), ["read", "write"], (name) => {
      calls.push(name);
      return Promise.resolve({ status: 200, json: [] });
    });
    assert(calls.length > 0, `${tool} ${argument} ${sent} never reached a read or write`);
  }
});
