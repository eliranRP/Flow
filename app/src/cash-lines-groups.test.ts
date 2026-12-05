import type { CashCurrencyRow, CashLine } from "@flow/shared";
import { describe, expect, it } from "vitest";
import { cashSummaryRows, notInProfitMinor } from "./cash";
import { groupLines, lineDayTitle, lineInitials, linesKnowRecurring, linesOrder, linesSummary } from "./cash-lines-groups";

const TODAY = "2026-10-11";

// Invented lines on יצא (the server sends each row positive on its own side).
function line(overrides: Partial<CashLine> & Pick<CashLine, "transaction_id" | "amount_minor">): CashLine {
  return {
    part: null,
    description: "ACH DEBIT SAMPLE CO 000",
    supplier_name: "סטודיו גל",
    project_name: "דירת הגפן",
    category_name: "חומרים",
    doc_date: "2026-10-09",
    cash_month_date: "2026-10-09",
    currency: "ILS",
    side: "out",
    source: "manual",
    ...overrides,
  };
}

const rows: CashLine[] = [
  line({ transaction_id: "a", amount_minor: 120_000n, cash_month_date: "2026-10-11", project_name: "דירת הגפן", category_name: "חומרים" }),
  line({ transaction_id: "b", amount_minor: 45_000n, cash_month_date: "2026-10-10", project_name: null, category_name: "חומרים", supplier_name: "אור חשמל" }),
  line({ transaction_id: "c", amount_minor: 300_000n, cash_month_date: "2026-10-10", project_name: "בית הים", category_name: "שיפוץ", supplier_name: "מים ושות׳", pending: true, in_pnl: false }),
  line({ transaction_id: "d", amount_minor: 45_000n, cash_month_date: "2026-10-02", project_name: "דירת הגפן", category_name: null, supplier_name: "אור חשמל" }),
];

describe("linesOrder", () => {
  it("reads the URL order and defaults to date", () => {
    expect(linesOrder("amount")).toBe("amount");
    expect(linesOrder("project")).toBe("project");
    expect(linesOrder("category")).toBe("category");
    expect(linesOrder("supplier")).toBe("supplier");
    expect(linesOrder("nope")).toBe("date");
    expect(linesOrder(null)).toBe("date");
    expect(linesOrder(undefined)).toBe("date");
    expect(linesOrder("")).toBe("date");
  });
});

describe("lineDayTitle", () => {
  it("names today and yesterday, and dates older days without a year", () => {
    expect(lineDayTitle("2026-10-11", TODAY)).toBe("היום • 11/10");
    expect(lineDayTitle("2026-10-10", TODAY)).toBe("אתמול • 10/10");
    expect(lineDayTitle("2026-10-02", TODAY)).toBe("02/10");
  });
});

describe("groupLines by date", () => {
  const groups = groupLines(rows, "date", "out", TODAY);

  it("makes one group per day, newest first, with the day's sum", () => {
    expect(groups.map((g) => g.title)).toEqual(["היום • 11/10", "אתמול • 10/10", "02/10"]);
    expect(groups.map((g) => g.total)).toEqual([120_000n, 345_000n, 45_000n]);
  });

  it("adds up to the page total", () => {
    const total = groups.reduce((sum, g) => sum + (g.total ?? 0n), 0n);
    expect(total).toBe(linesSummary(rows, "out").total);
  });
});

describe("groupLines by amount", () => {
  it("is one group, rows largest first, with no sum", () => {
    const [only] = groupLines(rows, "amount", "out", TODAY);
    expect(only?.title).toBe("מהגדול לקטן");
    expect(only?.total).toBeNull();
    expect(only?.rows.map((r) => r.transaction_id)).toEqual(["c", "a", "b", "d"]);
  });

  it("breaks an amount tie by date, newest first", () => {
    const [only] = groupLines(rows, "amount", "out", TODAY);
    expect(only?.rows.map((r) => r.transaction_id).slice(2)).toEqual(["b", "d"]);
  });
});

describe("groupLines by supplier (FLOW-1415)", () => {
  const grouped = [
    line({ transaction_id: "s1", amount_minor: 50_000n, cash_month_date: "2026-10-11", supplier_name: "אור חשמל", description: "חשמל אוקטובר" }),
    line({ transaction_id: "s2", amount_minor: 20_000n, cash_month_date: "2026-10-02", supplier_name: "אור חשמל", description: "חשמל ספטמבר" }),
    line({ transaction_id: "s3", amount_minor: 80_000n, cash_month_date: "2026-10-10", supplier_name: "מים ושות׳", description: "מים" }),
    // No supplier: the raw description is the group, so two unnamed lines do not collapse together.
    line({ transaction_id: "s4", amount_minor: 10_000n, cash_month_date: "2026-10-09", supplier_name: null, description: "ACH DEBIT 0001" }),
    line({ transaction_id: "s5", amount_minor: 15_000n, cash_month_date: "2026-10-08", supplier_name: null, description: "ACH DEBIT 0002" }),
    // Neither name nor description: the empty group.
    line({ transaction_id: "s6", amount_minor: 5_000n, cash_month_date: "2026-10-07", supplier_name: null, description: "" }),
    // An empty name is the same empty group, not a group titled "".
    line({ transaction_id: "s7", amount_minor: 1_000n, cash_month_date: "2026-10-01", supplier_name: "", description: "ignored when the name is empty" }),
  ];

  it("groups by supplier, largest first, and uses the description only when the supplier is missing", () => {
    const groups = groupLines(grouped, "supplier", "out", TODAY);
    expect(groups.map((g) => [g.title, g.total, g.rows.map((row) => row.transaction_id)])).toEqual([
      ["מים ושות׳", 80_000n, ["s3"]],
      ["אור חשמל", 70_000n, ["s1", "s2"]],
      ["ACH DEBIT 0002", 15_000n, ["s5"]],
      ["ACH DEBIT 0001", 10_000n, ["s4"]],
      ["בלי ספק", 6_000n, ["s6", "s7"]],
    ]);
    expect(groups.reduce((sum, g) => sum + (g.total ?? 0n), 0n)).toBe(linesSummary(grouped, "out").total);
  });

  it("breaks an equal supplier total by the group's newest line", () => {
    const tied = [
      line({ transaction_id: "old", amount_minor: 40_000n, cash_month_date: "2026-10-01", supplier_name: "ישן" }),
      line({ transaction_id: "new", amount_minor: 40_000n, cash_month_date: "2026-10-11", supplier_name: "חדש" }),
    ];
    expect(groupLines(tied, "supplier", "out", TODAY).map((g) => g.title)).toEqual(["חדש", "ישן"]);
  });
});

describe("groupLines by project and category", () => {
  it("groups by project, largest total first, with בלי פרויקט for no project", () => {
    const groups = groupLines(rows, "project", "out", TODAY);
    expect(groups.map((g) => [g.title, g.total])).toEqual([
      ["בית הים", 300_000n],
      ["דירת הגפן", 165_000n],
      ["בלי פרויקט", 45_000n],
    ]);
  });

  it("groups by category, with בלי קטגוריה for no category", () => {
    const groups = groupLines(rows, "category", "out", TODAY);
    expect(groups.map((g) => g.title)).toEqual(["שיפוץ", "חומרים", "בלי קטגוריה"]);
    expect(groups.reduce((sum, g) => sum + (g.total ?? 0n), 0n)).toBe(linesSummary(rows, "out").total);
  });
});

describe("groupLines by recurring or one-off (FLOW-1048, on FLOW-1035's flag)", () => {
  const flagged = rows.map((row) => ({ ...row, recurring: row.transaction_id === "b" || row.transaction_id === "d" }));

  it("reads ?order=recurring", () => {
    expect(linesOrder("recurring")).toBe("recurring");
  });

  it("puts the recurring lines first, then the one-off ones, each newest first with its sum", () => {
    const groups = groupLines(flagged, "recurring", "out", TODAY);
    expect(groups.map((g) => [g.title, g.total, g.rows.map((row) => row.transaction_id)])).toEqual([
      ["קבועים", 90_000n, ["b", "d"]],
      ["חד-פעמי", 420_000n, ["a", "c"]],
    ]);
    expect(groups.reduce((sum, g) => sum + (g.total ?? 0n), 0n)).toBe(linesSummary(rows, "out").total);
  });

  it("leaves out a group with no line", () => {
    const groups = groupLines(flagged.map((row) => ({ ...row, recurring: false })), "recurring", "out", TODAY);
    expect(groups.map((g) => g.title)).toEqual(["חד-פעמי"]);
  });

  it("knows the order only when every line carries the flag (an older server sends none)", () => {
    expect(linesKnowRecurring(flagged)).toBe(true);
    expect(linesKnowRecurring(rows)).toBe(false);
    expect(linesKnowRecurring([...flagged, ...rows.slice(0, 1)])).toBe(false);
    expect(linesKnowRecurring([])).toBe(false);
  });
});

describe("linesSummary", () => {
  it("counts the lines and the pending ones, and sums what profit leaves out", () => {
    expect(linesSummary(rows, "out")).toEqual({ total: 510_000n, count: 4, pending: 1, notInProfit: 300_000n });
  });

  it("has nothing pending or out of profit when no line has those flags", () => {
    expect(linesSummary([rows[0] as CashLine], "out")).toEqual({ total: 120_000n, count: 1, pending: 0, notInProfit: 0n });
  });
});

describe("the page total against Home's row", () => {
  it("equals the same side's figure in the month's cash summary", () => {
    const month: CashCurrencyRow = {
      currency: "ILS",
      in_minor: 0n,
      out_minor: 510_000n,
      net_minor: -510_000n,
      profit_minor: -210_000n,
      excluded_count: 0,
      excluded_in_minor: 0,
      excluded_out_minor: 0,
    } as unknown as CashCurrencyRow;
    const home = cashSummaryRows("2026-10", [month], "").find((row) => row.id === "out");
    expect(home?.amounts[0]?.minor).toBe(510_000n);
    expect(notInProfitMinor(month)).toBe(-300_000n);
  });
});

describe("lineInitials", () => {
  it("takes the first letter of the first two words", () => {
    expect(lineInitials("סטודיו גל")).toBe("סג");
    expect(lineInitials("מים ושות׳")).toBe("מו");
  });

  it("takes the first two letters of a one-word name, uppercased for Latin", () => {
    expect(lineInitials("אור")).toBe("או");
    expect(lineInitials("acme")).toBe("AC");
  });

  it("is ? with no name", () => {
    expect(lineInitials(null)).toBe("?");
    expect(lineInitials("   ")).toBe("?");
  });
});
