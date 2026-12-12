// FLOW-1032 (decision 0254): a loan payment Jev filed under a loan category is split onto its loan.
import { assert, assertEquals } from "jsr:@std/assert@1.0.19";
import { JEV_MODEL } from "./jev.ts";
import { createTagStore, tagWork } from "./jev_tag.ts";
import { loanPaymentEvidence } from "./jev_tag_plan.ts";
import { loanFromRow, loanSplit, matchLoan, planLoanFill, type TagLoan } from "./jev_tag_loan.ts";
import { company, COMPANY, expense, EXPENSE, memoryStore, PROJECT, projects, txnRow } from "./jev_tag_test_support.ts";

const MORTGAGE = "cccccccc-cccc-4ccc-8ccc-cccccccccccc";
const SECOND = "dddddddd-dddd-4ddd-8ddd-dddddddddddd";
const INTEREST = "eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee";
const PLAIN = "ffffffff-ffff-4fff-8fff-ffffffffffff";
const PRINCIPAL = "abababab-abab-4bab-8bab-abababababab";

/** 120,000.00 at 6 percent over 360 months, 100.00 escrow: 819.46 a month. */
function loanRow(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    id: MORTGAGE,
    currency: "USD",
    kind: "amortizing",
    status: "open",
    closed_on: null,
    principal_minor: 12000000,
    annual_rate_ppm: 60000,
    term_months: 360,
    start_date: "2026-01-01",
    payment_minor: 81946,
    escrow_minor: 10000,
    interest_only_months: null,
    amortization_months: null,
    balance_minor: 12000000,
    rates: [],
    last_payment_minor: null,
    ...overrides,
  };
}

function loan(overrides: Record<string, unknown> = {}): TagLoan {
  const parsed = loanFromRow(loanRow(overrides));
  assert(parsed);
  return parsed;
}

const line = { amountMinor: 81946n, currency: "USD", docDate: "2026-01-03" };

Deno.test("loanFromRow reads a candidate row and refuses one it cannot use", () => {
  assertEquals(loan().paymentMinor, 81946n);
  assertEquals(loan({ last_payment_minor: 83000 }).lastPaymentMinor, 83000n);
  assertEquals(loanFromRow(loanRow({ kind: "demand" })), null);
  assertEquals(loanFromRow(loanRow({ term_months: null })), null);
  assertEquals(loanFromRow(loanRow({ payment_minor: 819.46 })), null);
  assertEquals(loanFromRow(null), null);
});

Deno.test("matchLoan takes the one loan whose payment is the line", () => {
  assertEquals(matchLoan(line, [loan(), loan({ id: SECOND, payment_minor: 50000 })])?.id, MORTGAGE);
  // Two loans with the same payment: not sure, so none.
  assertEquals(matchLoan(line, [loan(), loan({ id: SECOND })]), null);
  // Another currency, a closed loan, a line before the loan, nothing left to pay.
  assertEquals(matchLoan({ ...line, currency: "ILS" }, [loan()]), null);
  assertEquals(matchLoan(line, [loan({ status: "closed", closed_on: "2025-12-31" })]), null);
  assertEquals(matchLoan({ ...line, docDate: "2025-12-15" }, [loan()]), null);
  assertEquals(matchLoan(line, [loan({ balance_minor: 0 })]), null);
  assertEquals(matchLoan({ ...line, amountMinor: 0n }, [loan()]), null);
});

Deno.test("matchLoan falls back to the loan's last payment, once its payment no longer matches", () => {
  // Escrow went up: the bank now takes 830.00, as last month.
  const raised = { ...line, amountMinor: 83000n };
  assertEquals(matchLoan(raised, [loan({ last_payment_minor: 83000 }), loan({ id: SECOND, payment_minor: 50000 })])?.id, MORTGAGE);
  assertEquals(matchLoan(raised, [loan({ last_payment_minor: 83000 }), loan({ id: SECOND, last_payment_minor: 83000 })]), null);
  // A payment match wins over another loan's last payment.
  assertEquals(matchLoan(line, [loan({ id: SECOND, last_payment_minor: 81946, payment_minor: 50000 }), loan()])?.id, MORTGAGE);
  assertEquals(matchLoan(raised, [loan()]), null);
});

Deno.test("an escrow change moves the payment a line matches from its date on, and the split's escrow", () => {
  const changed = loan({ escrow_changes: [{ effective_date: "2026-03-01", escrow_minor: 12500 }] });
  assertEquals(changed.escrowChanges, [{ effectiveDate: "2026-03-01", escrowMinor: 12500n }]);
  // Before the change the payment is the loan's own; from its date on, 2,500 more.
  assertEquals(matchLoan(line, [changed])?.id, MORTGAGE);
  const march = { ...line, amountMinor: 84446n, docDate: "2026-03-02" };
  assertEquals(matchLoan(march, [changed])?.id, MORTGAGE);
  assertEquals(matchLoan({ ...march, amountMinor: 81946n }, [changed]), null);
  const parts = loanSplit(march, changed);
  assertEquals(parts?.find((part) => part.part === "escrow")?.amountMinor, 12500n);
});

Deno.test("matchLoan leaves out a loan that already has a payment attached in the line's month", () => {
  assertEquals(matchLoan(line, [loan({ attached_months: ["2026-01"] })]), null);
  assertEquals(matchLoan(line, [loan({ attached_months: ["2025-12"] })])?.id, MORTGAGE);
  // A duplicate for an earlier month that syncs late, after the next month's payment.
  const late = { ...line, docDate: "2026-02-15" };
  assertEquals(matchLoan(late, [loan({ attached_months: ["2026-02", "2026-03"] })]), null);
  assertEquals(loan({ attached_months: ["2026-02", 3] }).attachedMonths, ["2026-02"]);
  // The other loan with the same payment is then the only one left.
  assertEquals(matchLoan(line, [loan({ attached_months: ["2026-01"] }), loan({ id: SECOND })])?.id, SECOND);
});

Deno.test("loanSplit is the schedule row for the date, principal taking the difference", () => {
  const parts = loanSplit(line, loan());
  assert(parts);
  assertEquals(parts.map((part) => [part.part, part.amountMinor]), [
    ["interest", 60000n],
    ["escrow", 10000n],
    ["principal", 11946n],
  ]);
  const raised = loanSplit({ ...line, amountMinor: 83000n }, loan());
  assertEquals(raised?.map((part) => part.amountMinor), [60000n, 10000n, 13000n]);
  assertEquals(raised?.map((part) => part.scheduledMinor), [60000n, 10000n, 11946n]);
  // The principal may not pass the balance.
  assertEquals(loanSplit(line, loan({ balance_minor: 100 })), null);
  assertEquals(planLoanFill(line, [loan()])?.loanId, MORTGAGE);
  assertEquals(planLoanFill(line, []), null);
});

function loanAnswers(categoryConfidence: number) {
  return {
    project: { type: "choice", choice: PROJECT, confidence: 0.5, probabilities: null },
    category: { type: "choice", choice: INTEREST, confidence: categoryConfidence, probabilities: null },
  };
}

const loanCategories = [{ id: INTEREST, name: "Interest", loanPart: "interest" }, { id: PLAIN, name: "Materials" }];

function loanLine(overrides: Parameters<typeof expense>[0] = {}) {
  return expense({ amountGross: -81946, amountNet: -81946, vatAmount: 0, amountOriginal: 81946, currency: "USD", docDate: "2026-01-03", ...overrides });
}

Deno.test("auto splits a loan payment Jev filed under a loan category, and never fills that category", async () => {
  const store = memoryStore();
  const report = await tagWork(
    [company({ categories: loanCategories, loans: [loan()], expenses: [loanLine()] })],
    store,
    () => Promise.resolve({ model: JEV_MODEL, answers: loanAnswers(0.97), usage: null }),
    "jev-test-key",
  );
  assertEquals(report.prefilled, 1);
  assertEquals(store.writes.length, 0, "no whole-line category, and the project was below the threshold");
  assertEquals(store.loanWrites.length, 1);
  assertEquals(store.loanWrites[0].companyId, COMPANY);
  assertEquals(store.loanWrites[0].transactionId, EXPENSE);
  assertEquals(store.loanWrites[0].loanId, MORTGAGE);
  assertEquals(store.loanWrites[0].confidence, 0.97);
  assertEquals(store.loanWrites[0].parts.map((part) => part.amountMinor), [60000n, 10000n, 11946n]);
});

Deno.test("a sure project and a loan category with no loan: the project is filled, the loan category never", async () => {
  const store = memoryStore();
  const sure = {
    project: { type: "choice", choice: PROJECT, confidence: 0.97, probabilities: null },
    category: { type: "choice", choice: INTEREST, confidence: 0.97, probabilities: null },
  };
  const report = await tagWork(
    [company({ categories: loanCategories, loans: [], expenses: [loanLine()] })],
    store,
    () => Promise.resolve({ model: JEV_MODEL, answers: sure, usage: null }),
    "jev-test-key",
  );
  assertEquals(report.prefilled, 1);
  assertEquals(store.writes.length, 1);
  assertEquals(store.writes[0].projectId, PROJECT);
  assertEquals(store.writes[0].categoryId, undefined);
  assertEquals(store.loanWrites.length, 0);
});

Deno.test("the store reads loans in auto mode, keeps tagging when that read fails, and sends the split", async () => {
  const bodies = new Map<string, unknown>();
  let loansAnswer: unknown = [loanRow(), { id: "not-a-loan" }];
  const fetch: typeof globalThis.fetch = (input, init) => {
    const url = String(input);
    if (init?.body) bodies.set(url.replace(/^.*\/rpc\//, ""), JSON.parse(String(init.body)));
    if (url.includes("/company_integrations")) {
      return Promise.resolve(Response.json([{ company_id: COMPANY, enabled: true, mode: "auto", threshold: 0.9 }]));
    }
    if (url.includes("/rpc/jev_projects")) return Promise.resolve(Response.json(projects));
    if (url.includes("/categories")) return Promise.resolve(Response.json([{ id: INTEREST, name: "Interest", loan_part: "interest" }]));
    if (url.includes("/transactions")) {
      return Promise.resolve(Response.json([txnRow({ amount_gross: -81946, amount_original: 81946, currency: "USD" })]));
    }
    if (url.includes("/rpc/jev_loan_candidates")) {
      return Promise.resolve(loansAnswer === null ? new Response("boom", { status: 500 }) : Response.json(loansAnswer));
    }
    if (url.includes("/rpc/jev_prefill_loan")) return Promise.resolve(Response.json({ loan: true }));
    return Promise.resolve(new Response(null, { status: 204 }));
  };
  const store = createTagStore(fetch, "http://db.test/", "service-role-test");
  const work = await store.listWork(10);
  assertEquals(work[0].loans?.map((row) => row.id), [MORTGAGE], "a row it cannot use is dropped");
  assertEquals(work[0].categories[0].loanPart, "interest");
  assertEquals(work[0].expenses[0].amountOriginal, 81946);
  assertEquals(work[0].expenses[0].currency, "USD");
  assertEquals(bodies.get("jev_loan_candidates"), { p_company: COMPANY });

  loansAnswer = null;
  const degraded = await store.listWork(10);
  assertEquals(degraded[0].loans, []);
  assertEquals(degraded[0].expenses.length, 1);

  const wrote = await store.prefillLoan({
    companyId: COMPANY,
    transactionId: EXPENSE,
    loanId: MORTGAGE,
    parts: loanSplit(line, loan()) ?? [],
    modelVersion: JEV_MODEL,
    confidence: 0.97,
  });
  assertEquals(wrote, true);
  assertEquals(bodies.get("jev_prefill_loan"), {
    p_company: COMPANY,
    p_transaction: EXPENSE,
    p_loan: MORTGAGE,
    p_parts: [
      { part: "interest", amount_minor: 60000, scheduled_minor: 60000 },
      { part: "escrow", amount_minor: 10000, scheduled_minor: 10000 },
      { part: "principal", amount_minor: 11946, scheduled_minor: 11946 },
    ],
    p_model: JEV_MODEL,
    p_confidence: 0.97,
  });
});

Deno.test("a loan category below the evidence floor, in shadow, on a set line, or with no loan writes nothing", async () => {
  const call = (confidence: number) => () =>
    Promise.resolve({ model: JEV_MODEL, answers: loanAnswers(confidence), usage: null });
  const cases: Array<[string, Parameters<typeof company>[0], number]> = [
    ["below the evidence floor", { expenses: [loanLine()] }, 0.45],
    ["shadow", { mode: "shadow", expenses: [loanLine()] }, 0.97],
    ["owner set the category", { expenses: [loanLine({ categoryAssigned: true })] }, 0.97],
    ["no loan matches", { expenses: [loanLine({ amountOriginal: 70000, amountGross: -70000 })] }, 0.97],
    ["a refund", { expenses: [loanLine({ amountGross: 81946 })] }, 0.97],
  ];
  for (const [name, overrides, confidence] of cases) {
    const store = memoryStore();
    const report = await tagWork(
      [company({ categories: loanCategories, loans: [loan()], projects, ...overrides })],
      store,
      call(confidence),
      "jev-test-key",
    );
    assertEquals(store.loanWrites.length, 0, name);
    assertEquals(store.writes.length, 0, name);
    assertEquals(report.prefilled, 0, name);
    assertEquals(report.tagged, 1, name);
  }
});

// FLOW-1382 (decision 0272): Jev spread its answer over the loan's parts (principal 0.66, interest
// 0.11) and a plain category (0.19), so no one category reached the threshold and the recurring
// payment waited unsplit. The loan categories together are the evidence; the exact amount decides.
const partCategories = [...loanCategories, { id: PRINCIPAL, name: "Principal", loanPart: "principal" }];

function spreadAnswers(principal: number, interest: number, plain: number) {
  return {
    project: { type: "choice", choice: PROJECT, confidence: 0.5, probabilities: null },
    category: {
      type: "choice",
      choice: principal >= plain ? PRINCIPAL : PLAIN,
      confidence: Math.max(principal, plain),
      probabilities: { [PRINCIPAL]: principal, [INTEREST]: interest, [PLAIN]: plain },
    },
  };
}

Deno.test("loanPaymentEvidence adds up the loan categories, and falls back to a loan pick", () => {
  const spread = spreadAnswers(0.66, 0.11, 0.19).category;
  assertEquals(loanPaymentEvidence(spread, { id: PRINCIPAL, confidence: 0.66 }, partCategories), 0.77);
  // No probabilities: the pick's confidence when it is a loan category, else nothing.
  assertEquals(loanPaymentEvidence({ choice: PRINCIPAL }, { id: PRINCIPAL, confidence: 0.6 }, partCategories), 0.6);
  assertEquals(loanPaymentEvidence({ choice: PLAIN }, { id: PLAIN, confidence: 0.9 }, partCategories), 0);
  // Never above 1, and junk in the probabilities counts for nothing.
  const junk = { probabilities: { [PRINCIPAL]: 0.8, [INTEREST]: 0.5, [PLAIN]: "x" } };
  assertEquals(loanPaymentEvidence(junk, null, partCategories), 1);
  assertEquals(loanPaymentEvidence({ probabilities: { [INTEREST]: -1, [PLAIN]: 1 } }, null, partCategories), 0);
});

Deno.test("auto splits a recurring loan payment Jev spread over the loan's parts, below the threshold", async () => {
  const store = memoryStore();
  const report = await tagWork(
    [company({ categories: partCategories, loans: [loan()], expenses: [loanLine()] })],
    store,
    () => Promise.resolve({ model: JEV_MODEL, answers: spreadAnswers(0.66, 0.11, 0.19), usage: null }),
    "jev-test-key",
  );
  assertEquals(report.prefilled, 1);
  assertEquals(store.writes.length, 0);
  assertEquals(store.loanWrites.length, 1);
  assertEquals(store.loanWrites[0].loanId, MORTGAGE);
  assertEquals(store.loanWrites[0].confidence, 0.77);
  assertEquals(store.loanWrites[0].parts.map((part) => part.amountMinor), [60000n, 10000n, 11946n]);
});

Deno.test("below the evidence floor, or with no exact loan match, nothing is split", async () => {
  for (const [answers, loans] of [
    // Jev reads it as something else more than as a loan payment.
    [spreadAnswers(0.3, 0.1, 0.6), [loan()]],
    // A loan payment, but no loan's payment is this amount.
    [spreadAnswers(0.66, 0.11, 0.19), [loan({ payment_minor: 90000 })]],
    // Two loans with this payment: not sure which, so none.
    [spreadAnswers(0.66, 0.11, 0.19), [loan(), loan({ id: SECOND })]],
  ] as const) {
    const store = memoryStore();
    await tagWork(
      [company({ categories: partCategories, loans: [...loans], expenses: [loanLine()] })],
      store,
      () => Promise.resolve({ model: JEV_MODEL, answers, usage: null }),
      "jev-test-key",
    );
    assertEquals(store.loanWrites.length, 0);
  }
});

Deno.test("a spread answer still writes nothing in shadow, on an owner-set line or on a refund", async () => {
  const cases: Array<[string, Parameters<typeof company>[0]]> = [
    ["shadow", { mode: "shadow", expenses: [loanLine()] }],
    ["owner set the line", { expenses: [loanLine({ userAssigned: true })] }],
    ["owner set the category", { expenses: [loanLine({ categoryAssigned: true })] }],
    ["a refund", { expenses: [loanLine({ amountGross: 81946 })] }],
  ];
  for (const [name, overrides] of cases) {
    const store = memoryStore();
    await tagWork(
      [company({ categories: partCategories, loans: [loan()], ...overrides })],
      store,
      () => Promise.resolve({ model: JEV_MODEL, answers: spreadAnswers(0.66, 0.11, 0.19), usage: null }),
      "jev-test-key",
    );
    assertEquals(store.loanWrites.length, 0, name);
    assertEquals(store.writes.length, 0, name);
  }
});

Deno.test("a plain pick with the loan parts together at the floor still splits on an exact match", async () => {
  const store = memoryStore();
  // Plain 0.45 is the pick; principal 0.3 and interest 0.25 make 0.55 on the loan.
  await tagWork(
    [company({ categories: partCategories, loans: [loan()], expenses: [loanLine()] })],
    store,
    () => Promise.resolve({ model: JEV_MODEL, answers: spreadAnswers(0.3, 0.25, 0.45), usage: null }),
    "jev-test-key",
  );
  assertEquals(store.loanWrites.length, 1);
  assertEquals(store.loanWrites[0].confidence, 0.55);
  assertEquals(store.writes.length, 0, "the plain pick is under the threshold, so no whole-line category either");
});
