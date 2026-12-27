import { QueryClient } from "@tanstack/react-query";
import { describe, expect, it, vi } from "vitest";
import { RECURRING_KEYS } from "./pace-write";
import { patchReadsRecurring, refreshLoanReads } from "./loan-write-refresh";
import { patchColumns } from "./screens/loan-detail-store";

// FLOW-1444. The columns the schedule rebuild trigger reads (loans_schedule_update, 20261123050701) and the status the
// recurring charges read (ln.status), from the live SQL. A patch field that writes none of these is no recurring read's input.
const SCHEDULE_AND_STATUS_COLUMNS = [
  "principal_minor", "annual_rate_ppm", "term_months", "start_date", "payment_minor", "escrow_minor", "kind",
  "interest_only_months", "amortization_months", "status",
];

describe("loan writes and the recurring reads (FLOW-1444)", () => {
  it("refetches the recurring reads for a write that changes the schedule or the status", () => {
    expect(patchReadsRecurring({ status: "paid_off", closedOn: "2026-09-30" })).toBe(true);
    expect(patchReadsRecurring({ status: "open" })).toBe(true);
    expect(patchReadsRecurring({ kind: "amortizing" })).toBe(true);
    expect(patchReadsRecurring({ interestOnlyMonths: 12 })).toBe(true);
    expect(patchReadsRecurring({ amortizationMonths: 240 })).toBe(true);
    expect(patchReadsRecurring({ termMonths: 300 })).toBe(true);
    expect(patchReadsRecurring({ paymentMinor: 250_000n })).toBe(true);
    expect(patchReadsRecurring({ paymentMinor: null })).toBe(true);
    expect(patchReadsRecurring({ escrowMinor: 81_226n })).toBe(true);
    expect(patchReadsRecurring({ escrowMinor: 0n })).toBe(true);
    expect(patchReadsRecurring({ projectId: "p-elm", escrowMinor: 81_226n })).toBe(true);
  });

  it("does not refetch them for a write that changes only a project, a category, a close date or the closing paid amount", () => {
    expect(patchReadsRecurring({ projectId: "p-elm" })).toBe(false);
    expect(patchReadsRecurring({ projectId: null })).toBe(false);
    expect(patchReadsRecurring({ categoryIds: { interest: "cat-interest" } })).toBe(false);
    expect(patchReadsRecurring({ refinancedIntoId: "loan-2" })).toBe(false);
    expect(patchReadsRecurring({ closedOn: "2026-09-30" })).toBe(false);
    expect(patchReadsRecurring({ closedOn: null })).toBe(false);
    expect(patchReadsRecurring({})).toBe(false);
  });

  it("maps each relevant patch field to a column the schedule or the status reads, and no other field to one", () => {
    const relevant = ["status", "kind", "interestOnlyMonths", "amortizationMonths", "termMonths", "paymentMinor", "escrowMinor"] as const;
    for (const field of relevant) {
      const columns = Object.keys(patchColumns({ [field]: field === "status" ? "open" : field === "kind" ? "amortizing" : 1 }));
      expect(columns.length).toBeGreaterThan(0);
      for (const column of columns) expect(SCHEDULE_AND_STATUS_COLUMNS).toContain(column);
    }
    const others = [
      { projectId: "p" }, { categoryIds: { interest: "c" } }, { refinancedIntoId: "l" }, { closedOn: "2026-09-30" },
    ] as const;
    for (const patch of others) {
      for (const column of Object.keys(patchColumns(patch))) expect(SCHEDULE_AND_STATUS_COLUMNS).not.toContain(column);
    }
  });

  it("refetches exactly the recurring keys for a relevant write, and none of them for an irrelevant one", async () => {
    const client = new QueryClient();
    const invalidate = vi.spyOn(client, "invalidateQueries").mockResolvedValue(undefined);
    await refreshLoanReads(client, patchReadsRecurring({ escrowMinor: 81_226n }));
    const relevantKeys = invalidate.mock.calls.map(([filter]) => filter?.queryKey?.[0]);
    for (const key of RECURRING_KEYS) expect(relevantKeys).toContain(key);
    expect(relevantKeys).toEqual(["loans", "project", "dashboard", "categories", ...RECURRING_KEYS]);

    invalidate.mockClear();
    await refreshLoanReads(client, patchReadsRecurring({ projectId: "p-elm" }));
    const irrelevantKeys = invalidate.mock.calls.map(([filter]) => filter?.queryKey?.[0]);
    for (const key of RECURRING_KEYS) expect(irrelevantKeys).not.toContain(key);
    expect(irrelevantKeys).toEqual(["loans", "project", "dashboard", "categories"]);
  });
});
