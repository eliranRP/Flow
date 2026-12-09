import { describe, expect, it } from "vitest";
import { SAMPLE_AMORTIZING, SAMPLE_BALLOON, SAMPLE_DEMAND, SAMPLE_INTEREST_ONLY, SAMPLE_PAID_OFF } from "../dev/loan-detail-sample";
import type { LoanPayment } from "./loan-detail-data";
import { latePayment, loanOutlook, paidInPeriod, wholeMinor } from "./loan-outlook";

// FLOW-434: the loan page's next payment, years ahead and paid this year (invented loans).

function pay(docDate: string, interest: bigint, escrow: bigint, principal: bigint, fees = 0n): LoanPayment {
  return { transactionId: docDate, docDate, needsReview: false, interestMinor: interest, escrowMinor: escrow, principalMinor: principal, feesMinor: fees, totalMinor: interest + escrow + principal + fees, parts: fees > 0n ? 4 : 3 };
}

describe("loanOutlook", () => {
  it("starts at the payment due today or later and reads to the last payment", () => {
    const outlook = loanOutlook(SAMPLE_AMORTIZING, "2026-10-09");
    expect(outlook?.next.dueDate).toBe("2026-11-01");
    expect(outlook?.toEnd.payments).toBeGreaterThan(12);
    expect(outlook?.endDate.slice(0, 4)).toBe(outlook?.endYear);
    expect((outlook?.endDate ?? "") >= (outlook?.next.dueDate ?? "~")).toBe(true);
  });

  // FLOW-427 (C20-1): the principal still to pay is the balance in the books, for every kind.
  it.each([
    ["amortizing", SAMPLE_AMORTIZING],
    ["interest only", SAMPLE_INTEREST_ONLY],
    ["balloon", SAMPLE_BALLOON],
  ])("starts the payments left from the balance: %s", (_kind, loan) => {
    const outlook = loanOutlook(loan, "2026-10-09");
    expect(outlook?.toEnd.totals.principal).toBe(loan.balanceMinor);
    // The next payment is the loan's own, outside months of interest only.
    if (loan.kind !== "interest_only") expect(outlook?.next.paymentMinor).toBe(loan.paymentMinor);
  });

  it("keeps the months of interest only still ahead, then amortizes over the rest of the term", () => {
    // A 24-month loan started 2026-03-01 with 12 months of interest only (the sample bridge is now a 6-month note).
    const loan = { ...SAMPLE_INTEREST_ONLY, startDate: "2026-03-01", termMonths: 24, interestOnlyMonths: 12, paymentMinor: 2_115_566n, balanceMinor: 23_000_000n };
    const outlook = loanOutlook(loan, "2026-10-09");
    // Started 2026-03-01 with 12 months of interest only: November to February pay no principal.
    expect(outlook?.next).toMatchObject({ dueDate: "2026-11-01", principalMinor: 0n });
    expect(outlook?.toEnd.totals.principal).toBe(23_000_000n);
    expect(outlook?.endYear).toBe("2028");
    // Past them, a balance above the schedule leaves more for the last payment.
    const later = loanOutlook(loan, "2027-06-09");
    expect(later?.next.principalMinor).toBeGreaterThan(0n);
    expect(later?.toEnd.totals.principal).toBe(23_000_000n);
  });

  it("keeps the balloon at the end of the term", () => {
    const outlook = loanOutlook(SAMPLE_BALLOON, "2026-10-09");
    expect(outlook?.endYear).toBe("2031");
    expect(outlook?.endDate).toBe("2031-06-01");
  });

  it("has none once the balance is paid", () => {
    expect(loanOutlook({ ...SAMPLE_AMORTIZING, balanceMinor: 0n }, "2026-10-09")).toBeNull();
  });

  it("counts the payment due today as next", () => {
    expect(loanOutlook(SAMPLE_AMORTIZING, "2026-11-01")?.next.dueDate).toBe("2026-11-01");
  });

  it("has none for a demand loan or one that ended", () => {
    expect(loanOutlook(SAMPLE_DEMAND, "2026-10-09")).toBeNull();
    expect(loanOutlook(SAMPLE_PAID_OFF, "2026-10-09")).toBeNull();
    // A loan marked paid off or closed while its schedule still runs has no next payment either.
    expect(loanOutlook({ ...SAMPLE_AMORTIZING, status: "paid_off" }, "2026-10-09")).toBeNull();
    expect(loanOutlook({ ...SAMPLE_AMORTIZING, status: "closed" }, "2026-10-09")).toBeNull();
  });
});

describe("loanOutlook with an escrow change (FLOW-1435)", () => {
  it("takes the escrow due on the next payment, and leaves principal and interest as they were", () => {
    const before = loanOutlook(SAMPLE_AMORTIZING, "2026-10-09");
    const changed = { ...SAMPLE_AMORTIZING, escrowChanges: [{ id: "esc-1", effectiveDate: "2026-11-01", escrowMinor: 50_000n, note: null }] };
    const after = loanOutlook(changed, "2026-10-09");
    expect(after?.next.dueDate).toBe(before?.next.dueDate);
    expect(after?.next.escrowMinor).toBe(50_000n);
    expect(after?.next.interestMinor).toBe(before?.next.interestMinor);
    expect(after?.next.principalMinor).toBe(before?.next.principalMinor);
    expect(after?.next.paymentMinor).toBe((before?.next.paymentMinor ?? 0n) - SAMPLE_AMORTIZING.escrowMinor + 50_000n);
    expect(after?.toEnd.totals.principal).toBe(before?.toEnd.totals.principal);
    // A change after the next payment counts once that payment is the next.
    const later = { ...SAMPLE_AMORTIZING, escrowChanges: [{ id: "esc-1", effectiveDate: "2026-12-01", escrowMinor: 50_000n, note: null }] };
    expect(loanOutlook(later, "2026-10-09")?.next.escrowMinor).toBe(SAMPLE_AMORTIZING.escrowMinor);
    expect(loanOutlook(later, "2026-11-09")?.next.escrowMinor).toBe(50_000n);
  });
});

describe("paidInPeriod", () => {
  const payments = [pay("2026-01-01", 100n, 50n, 10n), pay("2025-12-01", 999n, 0n, 0n), pay("2026-02-01", 100n, 50n, 12n, 5n)];

  it("adds up the year's attached payments part by part", () => {
    const paid = paidInPeriod(payments, "2026");
    expect(paid).toMatchObject({ payments: 2, totalMinor: 327n, totals: { interest: 200n, escrow: 100n, principal: 22n, fees: 5n } });
  });

  it("adds up every attached payment since the loan started for \"all\"", () => {
    const paid = paidInPeriod(payments, "all");
    expect(paid).toMatchObject({ payments: 3, totalMinor: 1326n, totals: { interest: 1199n, escrow: 100n, principal: 22n, fees: 5n } });
  });
});

describe("labels", () => {
  it("rounds to whole units", () => {
    expect(wholeMinor(12_349n)).toBe(12_300n);
    expect(wholeMinor(12_350n)).toBe(12_400n);
  });
});

// FLOW-1258: a scheduled payment more than 10 days past with nothing recorded from 15 days before it on.
describe("latePayment", () => {
  // The sample loan was added to the app long ago unless a test says otherwise.
  const paid = (lastPaidOn: string | null, addedOn: string | null = "2025-01-01") => ({ lastPaidOn, addedOn });

  it("is on time when the last due date was paid, early or late in its grace", () => {
    expect(latePayment(SAMPLE_AMORTIZING, paid("2026-11-05"), "2026-11-22")).toBeNull();
    // December's payment made in November, before its date.
    expect(latePayment(SAMPLE_AMORTIZING, paid("2026-11-20"), "2026-12-20")).toBeNull();
  });

  it("waits out the grace: due 12-01, nothing since 11-05, late only after 12-11", () => {
    expect(latePayment(SAMPLE_AMORTIZING, paid("2026-11-05"), "2026-12-11")).toBeNull();
    expect(latePayment(SAMPLE_AMORTIZING, paid("2026-11-05"), "2026-12-12")).toBe("2026-12-01");
  });

  it("calls a loan with no payment in the books late for a date on or after the day it was added (FLOW-1263)", () => {
    const fresh = { ...SAMPLE_AMORTIZING, startDate: "2026-10-01" };
    // Added 09-20, before its first date: 10-01 and 11-01 both missed, still late, for the latest.
    expect(latePayment(fresh, paid(null, "2026-09-20"), "2026-11-22")).toBe("2026-11-01");
    // Added after its latest past date: its history predates the books, so no card.
    expect(latePayment(fresh, paid(null, "2026-11-10"), "2026-11-22")).toBeNull();
    // The day it was added unknown: never late without a payment.
    expect(latePayment(fresh, paid(null, null), "2026-11-22")).toBeNull();
  });

  it("counts a payment from 15 days before the due date on, and not a day earlier", () => {
    expect(latePayment(SAMPLE_AMORTIZING, paid("2026-11-16"), "2026-12-12")).toBeNull();
    expect(latePayment(SAMPLE_AMORTIZING, paid("2026-11-15"), "2026-12-12")).toBe("2026-12-01");
  });

  it("checks only the latest past due date: a gap before it is not late once that date is paid", () => {
    // Nothing for 10-01 or 11-01, but 12-01 paid on 12-03.
    expect(latePayment(SAMPLE_AMORTIZING, paid("2026-12-03"), "2026-12-20")).toBeNull();
  });

  it("never calls a demand loan or a paid-off loan late", () => {
    expect(latePayment(SAMPLE_DEMAND, paid(null), "2026-11-22")).toBeNull();
    expect(latePayment(SAMPLE_PAID_OFF, paid(null), "2026-11-22")).toBeNull();
  });

  it("has nothing late before the first due date passes its grace", () => {
    // The first payment is due on the start date: 11-15 is still inside its grace on 11-22.
    expect(latePayment({ ...SAMPLE_AMORTIZING, startDate: "2026-11-15" }, paid(null), "2026-11-22")).toBeNull();
  });
});
