import { describe, expect, it } from "vitest";
import { type ForecastItem, forecastTotal } from "@flow/shared";
import { lateNote, monthEndChart } from "./forecast-chart";
import { monthForecastBoardSample } from "./forecast-sample";

function item(key: string, lateDays = 0): ForecastItem {
  return {
    key, direction: "income", kind: "invoice", name: key, currency: "USD", usual: 10_000n, minor: 10_000n, day: null, description: null, due_on: null,
    moved_out: false, overridden: false, expected_on: null, late_days: lateDays, category_id: null, project_id: null, project_name: null, pace: null, line_start: null,
  };
}

describe("תזרים צפוי's sum (spec-cash2)", () => {
  it("says only what is late under צפוי להיכנס: the count is in the rows, not in a note", () => {
    const { data, today } = monthForecastBoardSample("board");
    expect(lateNote(data.build, today)).toBe("2 באיחור");
    const changed = monthForecastBoardSample("changed");
    expect(lateNote(changed.data.build, changed.today)).toBe("אחד באיחור");
  });

  it("says nothing when nothing is late", () => {
    expect(lateNote({ income: [item("a"), item("b")] }, "2026-10-11")).toBeNull();
    expect(lateNote({ income: [] }, "2026-10-11")).toBeNull();
    expect(lateNote({ income: [item("a", 3)] }, "2026-10-11")).toBe("אחד באיחור");
  });

  it("adds up: today plus what is still expected in, minus what is still expected out, is the month's end", () => {
    const { data, net } = monthForecastBoardSample("board");
    expect(net + data.build.incomeTotal - data.build.expenseTotal).toBe(forecastTotal(net, data.build));
    expect(forecastTotal(net, data.build)).toBe(-574_100n);
  });
});

describe("תזרים צפוי's chart", () => {
  it("draws May to September as they ended and October in progress, so far plus still expected", () => {
    const { data, months } = monthForecastBoardSample("board");
    const chart = monthEndChart("2026-10", months ?? new Map(), { incomeMinor: data.build.incomeTotal, expenseMinor: data.build.expenseTotal }, "USD");
    expect(chart.months.map((month) => month.label)).toEqual(["מאי", "יוני", "יולי", "אוג׳", "ספט׳", "אוק׳ (צפי)"]);
    expect(chart.months.at(-1)).toMatchObject({ incomeMinor: 2_487_800n, expenseMinor: 4_206_900n, ahead: { incomeMinor: 1_975_000n, expenseMinor: 830_000n } });
    expect(chart.months.slice(0, -1).every((month) => month.ahead == null)).toBe(true);
    expect(chart.sub).toBe("מאי עד סוף אוקטובר");
    expect(chart.label).toBe("נכנס ויצא לפי חודש, מאי עד סוף אוקטובר. אוקטובר עד היום: נכנס $24,878, יצא $42,069; צפוי עוד: נכנס $19,750, יצא $8,300");
  });

  it("starts at the first month with money for a young company, and keeps the month in progress alone", () => {
    const young = monthEndChart("2026-10", new Map([["2026-09", { incomeMinor: 100n, expenseMinor: 0n }]]), { incomeMinor: 0n, expenseMinor: 0n }, "USD");
    expect(young.months.map((month) => month.key)).toEqual(["2026-09", "2026-10"]);
    expect(young.sub).toBe("ספטמבר עד סוף אוקטובר");
    const first = monthEndChart("2026-10", new Map(), { incomeMinor: 5_000n, expenseMinor: 0n }, "USD");
    expect(first.months).toHaveLength(1);
    expect(first.sub).toBe("עד סוף אוקטובר");
    expect(first.label).toContain("אוקטובר עד היום: נכנס $0, יצא $0; צפוי עוד: נכנס $50, יצא $0");
  });
});
