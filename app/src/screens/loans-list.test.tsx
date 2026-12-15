import { screen } from "@testing-library/react";
import { renderWithProviders } from "../test-render";
import { describe, expect, it } from "vitest";
import { groupLoansByKind, splitLoanGroups, type LoanListRow } from "./loan-list";
import { LoansList, loanRowHintParts, loansAttention } from "./loans-list";
import type { LoansHostCtx } from "./loans-host";

// FLOW-1046: the Loans list's groups by kind, its row lines and its דורש טיפול cards. Invented loans.

function row(id: string, name: string, extra: Partial<LoanListRow> = {}): LoanListRow {
  return { id, name, currency: "USD", balanceMinor: 1_000_000n, flaggedParts: 0, projectId: null, projectName: null, ...extra };
}

describe("groupLoansByKind", () => {
  it("puts the rows in the kinds' order, alphabetical inside each, with no empty group", () => {
    const groups = groupLoansByKind([
      row("d", "שותף", { kind: "demand", balanceMinor: 300n }),
      row("b", "גישור", { kind: "interest_only" }),
      row("m2", "משכנתא ב"),
      row("m1", "משכנתא א", { kind: "amortizing" }),
    ]);
    expect(groups.map((group) => [group.title, group.rows.map((item) => item.id)])).toEqual([
      ["פריסה רגילה", ["m1", "m2"]],
      ["ריבית בלבד", ["b"]],
      ["לפי דרישה", ["d"]],
    ]);
    expect(groups[0]?.totals).toEqual([{ currency: "USD", minor: 2_000_000n }]);
  });

  it("keeps one sum per currency, since two currencies do not add", () => {
    const [group] = groupLoansByKind([row("a", "א"), row("b", "ב", { currency: "ILS", balanceMinor: 5n })]);
    expect(group?.totals).toEqual([{ currency: "USD", minor: 1_000_000n }, { currency: "ILS", minor: 5n }]);
  });

  it("draws a balloon loan in its own group", () => {
    expect(groupLoansByKind([row("a", "א", { kind: "balloon" })]).map((group) => group.title)).toEqual(["בלון"]);
  });
});

describe("splitLoanGroups (FLOW-1410)", () => {
  it("is flat while no kind has two loans", () => {
    const { groups, flat } = splitLoanGroups([row("b", "גישור", { kind: "interest_only" }), row("m", "משכנתא"), row("d", "שותף", { kind: "demand" })]);
    expect(groups).toEqual([]);
    expect(flat.map((item) => item.id)).toEqual(["b", "m", "d"]);
  });

  it("groups a kind with two or more, and keeps the other loans in one alphabetical list", () => {
    const { groups, flat } = splitLoanGroups([row("m2", "משכנתא ב"), row("d", "שותף", { kind: "demand" }), row("m1", "משכנתא א"), row("b", "גישור", { kind: "interest_only" })]);
    expect(groups.map((group) => [group.title, group.rows.map((item) => item.id)])).toEqual([["פריסה רגילה", ["m1", "m2"]]]);
    expect(flat.map((item) => item.id)).toEqual(["b", "d"]);
  });
});

/** The row's line under its name, its parts joined as the row shows them. */
function loanRowHint(...args: Parameters<typeof loanRowHintParts>): string {
  return loanRowHintParts(...args).map((part) => part.text).join(" · ");
}

describe("loanRowHintParts", () => {
  it("says the next payment and the project, ממתין לבדיקה first when payments wait", () => {
    expect(loanRowHint(row("a", "א", { projectName: "דירת הגפן", next: { dueDate: "2026-11-20", amountMinor: 524_000n } }))).toBe("הבא 20/11 · $5,240 · דירת הגפן");
    expect(loanRowHint(row("a", "א", { flaggedParts: 2, kind: "demand" }))).toBe("ממתין לבדיקה · בלי תשלום קבוע · בלי פרויקט");
  });

  it("says בלי תשלום קבוע for a loan with no next payment when the outlooks are known, and leaves the part out when they are not (FLOW-1339)", () => {
    expect(loanRowHint(row("a", "א", { projectName: "דירת הגפן" }))).toBe("בלי תשלום קבוע · דירת הגפן");
    expect(loanRowHint(row("a", "א", { projectName: "דירת הגפן", outlooksUnknown: true }))).toBe("דירת הגפן");
    expect(loanRowHint(row("a", "א", { flaggedParts: 1, outlooksUnknown: true }))).toBe("ממתין לבדיקה · בלי פרויקט");
    expect(loanRowHint(row("a", "א", { kind: "demand", outlooksUnknown: true }))).toBe("בלי תשלום קבוע · בלי פרויקט");
    expect(loanRowHint(row("a", "א", { outlooksUnknown: true, next: { dueDate: "2026-11-20", amountMinor: 524_000n } }))).toBe("הבא 20/11 · $5,240 · בלי פרויקט");
  });

  it("says the kind after ממתין לבדיקה when the row is outside a group (FLOW-1410)", () => {
    expect(loanRowHint(row("a", "א", { next: { dueDate: "2027-01-01", amountMinor: 524_000n } }), true)).toBe("פריסה רגילה · הבא 01/01 · $5,240 · בלי פרויקט");
    expect(loanRowHint(row("a", "א", { flaggedParts: 1, kind: "interest_only", next: { dueDate: "2027-01-01", amountMinor: 524_000n } }), true)).toBe("ממתין לבדיקה · ריבית בלבד · הבא 01/01 · $5,240 · בלי פרויקט");
    expect(loanRowHint(row("a", "א", { status: "paid_off", closedOn: "2026-03-31", kind: "balloon" }), true)).toBe("בלון · נפרעה 03/2026 · בלי פרויקט");
  });

  it("says how and when a closed loan ended", () => {
    expect(loanRowHint(row("a", "א", { status: "paid_off", closedOn: "2026-03-31", projectName: "הנשיא" }))).toBe("נפרעה 03/2026 · הנשיא");
  });
});

describe("loansAttention", () => {
  const href = (id: string) => `/loans/${id}`;

  it("lists a late payment first, then the loans waiting for a check", () => {
    const rows = [
      row("n", "שטר הזית", { flaggedParts: 1 }),
      row("b", "גישור", { next: { dueDate: "2026-12-01", amountMinor: 131_200n }, lateOn: "2026-11-01" }),
      row("c", "סגורה", { flaggedParts: 3, status: "closed" }),
    ];
    const cards = loansAttention(rows, href);
    expect(cards.map((card) => [card.id, card.title, card.to])).toEqual([
      ["late:b", "גישור · תשלום באיחור", "/loans/b"],
      ["check:n", "שטר הזית · תשלום אחד לבדיקה", "/loans/n"],
    ]);
  });

  it("drops a loan's cards once its payment is recorded and its payments are checked (FLOW-1419)", () => {
    const before = [row("b", "גישור", { flaggedParts: 2, lateOn: "2026-11-01" })];
    expect(loansAttention(before, href).map((card) => card.id)).toEqual(["late:b", "check:b"]);
    expect(loansAttention([row("b", "גישור", { flaggedParts: 2 })], href).map((card) => card.id)).toEqual(["check:b"]);
    expect(loansAttention([row("b", "גישור", { flaggedParts: 0 })], href)).toEqual([]);
  });

  it("has no card for a payment that is only due soon", () => {
    expect(loansAttention([row("m", "משכנתא", { next: { dueDate: "2026-11-25", amountMinor: 524_000n } })], href)).toEqual([]);
  });
});


describe("a row's hint (FLOW-1338)", () => {
  const ctx = (rows: LoanListRow[]): LoansHostCtx => ({
    rows, loading: false, failed: false, empty: false, summary: null, currency: "USD", holdWrites: false, retrying: false,
    retry: () => undefined, openNew: () => undefined, newRef: { current: null }, emptyRef: { current: null }, openLoan: () => undefined,
    summaryHref: "/loans/summary", offline: false, offlineSince: null, loanHref: (id) => `/loans/${id}`,
  });

  it("keeps the next payment's date with its amount as one part that shows whole or drops, never cut to הבא…", () => {
    const { container } = renderWithProviders(
      <LoansList ctx={ctx([row("a", "משכנתא", { flaggedParts: 1, projectName: "פרויקט גפן", next: { dueDate: "2026-11-15", amountMinor: 131_200n } })])} />,
      { route: "/loans" },
    );
    const whole = [...container.querySelectorAll(".ui-hint-part-whole")].map((part) => part.textContent);
    expect(whole).toEqual([" · הבא 15/11 · $1,312"]);
    const cut = [...container.querySelectorAll(".ui-hint-part:not(.ui-hint-part-whole)")].map((part) => part.textContent);
    expect(cut.join("|")).not.toContain("הבא");
  });

  it("keeps בלי תשלום קבוע out of the row's text and label when the outlooks are not known (FLOW-1339)", () => {
    const rows = [row("a", "משכנתא", { projectName: "פרויקט גפן", outlooksUnknown: true })];
    const { container, rerender } = renderWithProviders(<LoansList ctx={ctx(rows)} />, { route: "/loans" });
    expect(container.textContent).not.toContain("בלי תשלום קבוע");
    expect(screen.getByRole("button", { name: /^משכנתא / })).not.toHaveAccessibleName(/בלי תשלום קבוע/);
    rerender(<LoansList ctx={ctx([row("a", "משכנתא", { projectName: "פרויקט גפן" })])} />);
    expect(container.textContent).toContain("בלי תשלום קבוע");
  });
});
