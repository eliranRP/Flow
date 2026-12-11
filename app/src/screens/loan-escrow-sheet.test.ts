import { describe, expect, it } from "vitest";
import { escrowChangeLine } from "./loan-copy";
import { escrowMinorOfInput, paymentWithEscrow } from "./loan-escrow-sheet";
import { SAMPLE_AMORTIZING } from "../dev/loan-detail-sample";
import { scheduleRowsOf } from "./loan-outlook";

describe("the escrow sheet (FLOW-1435)", () => {
  it("reads the amount field as cents, 0 or more", () => {
    expect(escrowMinorOfInput("812.26")).toBe(81_226n);
    expect(escrowMinorOfInput("1,250")).toBe(125_000n);
    expect(escrowMinorOfInput("0")).toBe(0n);
    expect(escrowMinorOfInput("")).toBeNull();
    expect(escrowMinorOfInput("-5")).toBeNull();
    expect(escrowMinorOfInput("abc")).toBeNull();
  });

  it("says the payment the new escrow makes on the first row from the day: its principal and interest stay", () => {
    const rows = scheduleRowsOf(SAMPLE_AMORTIZING);
    const row = rows?.find((item) => item.dueDate >= "2026-11-01");
    expect(row).toBeDefined();
    expect(paymentWithEscrow(rows, "2026-10-15", 50_000n)).toBe((row?.interestMinor ?? 0n) + (row?.principalMinor ?? 0n) + 50_000n);
    expect(paymentWithEscrow(null, "2026-10-15", 50_000n)).toBeNull();
    // A day after the last due date has no row to price.
    expect(paymentWithEscrow(rows, "2099-01-01", 50_000n)).toBeNull();
  });

  it("says which payments it changes", () => {
    expect(escrowChangeLine("2026-12-01", "2026-10-09", 0, "2026-11-01")).toBe(
      "מ־01/12/2026 התשלום החודשי לפי הסכום החדש. קרן וריבית לא משתנות, ותשלומים קודמים נשארים כפי שהם.");
    expect(escrowChangeLine("2026-10-09", "2026-10-09", 0, "2026-11-01")).toBe(
      "התשלום הבא, 01/11, יהיה לפי הסכום החדש. קרן וריבית לא משתנות, ותשלומים קודמים נשארים כפי שהם.");
    expect(escrowChangeLine("2026-09-01", "2026-10-09", 2, "2026-11-01")).toBe(
      "2 תשלומים שויכו מאז 01/09/2026, והם נשארים כפי שהם. התאריך קובע רק ממתי הלוח והצפי לפי הסכום החדש.");
    // One attached payment uses the singular; zero attached payments still talks about the next one.
    expect(escrowChangeLine("2026-09-01", "2026-10-09", 1, "2026-11-01")).toBe(
      "תשלום אחד שויך מאז 01/09/2026, והם נשארים כפי שהם. התאריך קובע רק ממתי הלוח והצפי לפי הסכום החדש.");
    expect(escrowChangeLine("2026-09-01", "2026-10-09", 0, "2026-11-01")).toBe(
      "התשלום הבא, 01/11, יהיה לפי הסכום החדש. קרן וריבית לא משתנות, ותשלומים קודמים נשארים כפי שהם.");
    // No next due date: the line names the effective day, including when that day is today.
    expect(escrowChangeLine("2026-10-09", "2026-10-09", 0, null)).toBe(
      "מ־09/10/2026 התשלום החודשי לפי הסכום החדש. קרן וריבית לא משתנות, ותשלומים קודמים נשארים כפי שהם.");
  });
});
