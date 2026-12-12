import { fireEvent, screen, within } from "@testing-library/react";
import { useState } from "react";
import { describe, expect, it, vi } from "vitest";
import { homeActivityLines } from "../dev/home-activity-sample";
import { RECURRING_FIXTURE } from "../recurring-sample";
import type { ScheduleRow } from "../recurring-schedule";
import { renderWithProviders } from "../test-render";
import { israelToday } from "../ui/date-math";
import { activityGroups, HomeActivity, mergeLoanParts, monthFilter, onceActivity, pastActivityGroups, regroupSkipped, scheduleActivity, type ActivityFilter, type ActivitySkip, type ActivityGroup, type HomeActivityData } from "./home-activity";

// This year's October, so the line dates read without a year.
const MONTH = `${israelToday().slice(0, 4)}-10`;
const LINES = homeActivityLines(MONTH);
const groupsFor = (filter: ActivityFilter, lines = LINES) => activityGroups({ schedule: RECURRING_FIXTURE, lines, filter, base: "USD", search: "" });

describe("the month's activity groups (FLOW-1036)", () => {
  it("puts late and soon charges in נותר לשלם, late first, and arrived ones in קבועים ששולמו", () => {
    const { left, paid } = scheduleActivity(RECURRING_FIXTURE, "");
    expect(left.map((row) => row.title)).toEqual([
      "Elm Row unit 2", "Brightline Power", "Juniper Pointe HOA", "Harborlink Internet", "Keystone Mutual", "Clearway Waste", "Docsuite",
    ]);
    expect(left[0]).toMatchObject({ mark: "late", meta: "באיחור", income: true, minor: 165_000n });
    expect(left.find((row) => row.title === "Keystone Mutual")).toMatchObject({ mark: "due", meta: "צפוי ב־20", income: false });
    expect(paid.map((row) => row.title)).toEqual(["Bayside Water Utility", "Signalpoint Mobile", "Brightside Pest", "Birch Lane rent", "Juniper Ct rent"]);
    // An arrived charge shows what came, not its usual amount; it opens the charge's page.
    expect(paid[0]).toMatchObject({ mark: "paid", minor: 14_200n, href: "/recurring/expense/water", meta: "Elm Row · חשמל ומים" });
  });

  // FLOW-1079: a charge taken out of this month's forecast.
  it("moves a charge out of the forecast from נותר לשלם to הוצא מהצפי, which no total counts", () => {
    const keystone = "party:expense:insurance:USD";
    const { left, skipped } = scheduleActivity(RECURRING_FIXTURE, "", new Set([keystone]), "נובמבר");
    expect(left.some((row) => row.title === "Keystone Mutual")).toBe(false);
    expect(skipped).toEqual([expect.objectContaining({ title: "Keystone Mutual", meta: "לא צפוי בנובמבר", forecastKey: keystone })]);
    const groups = activityGroups({ schedule: RECURRING_FIXTURE, lines: LINES, filter: "all", base: "USD", search: "", skipped: new Set([keystone]), monthLabel: "נובמבר" });
    expect(groups.map((group) => group.id)).toEqual(["left", "skipped", "paid", "once"]);
    expect(groups[0]?.outMinor).toBe((groupsFor("all")[0]?.outMinor ?? 0n) - 21_200n);
  });

  it("gives a charge in another currency no key to take out (the forecast never counted it)", () => {
    const euro = RECURRING_FIXTURE.map((row) => (row.party_id === "insurance" ? { ...row, currency: "EUR" } : row));
    expect(scheduleActivity(euro, "", new Set(), "", "USD").left.find((row) => row.title === "Keystone Mutual")?.forecastKey).toBeUndefined();
  });

  it("on a month to come, moves a row just taken out under הוצא מהצפי and drops one just put back", () => {
    const row = (key: string, forecastKey: string, minor: bigint) => ({ key, title: key, meta: "", mark: "due" as const, minor, currency: "USD", income: false, forecastKey });
    const groups: ActivityGroup[] = [
      { id: "p1", title: "Elm Row", rows: [row("a", "party:expense:a:USD", 100n), row("b", "party:expense:b:USD", 50n)], outMinor: 150n, inMinor: 0n, due: true },
      { id: "skipped", title: "הוצא מהצפי", rows: [row("c", "party:expense:c:USD", 20n)], outMinor: 20n, inMinor: 0n, due: true },
    ];
    const next = regroupSkipped(groups, new Set(["party:expense:a:USD"]), "ינואר", "USD");
    expect(next.map((group) => [group.id, group.rows.map((item) => item.key), group.outMinor])).toEqual([["p1", ["b"], 50n], ["skipped", ["a"], 100n]]);
    expect(next[1]?.rows[0]?.meta).toBe("לא צפוי בינואר");
  });

  it("leaves a charge due in a later month out", () => {
    const { left, paid } = scheduleActivity(RECURRING_FIXTURE, "");
    expect([...left, ...paid].some((row) => row.title === "Fernway Lawn")).toBe(false);
  });

  it("signs the server's negative expense amounts away", () => {
    const negative: ScheduleRow[] = RECURRING_FIXTURE.map((row) => (row.direction === "expense" ? { ...row, typical_amount_minor: -row.typical_amount_minor } : row));
    expect(scheduleActivity(negative, "").left.find((row) => row.title === "Brightline Power")?.minor).toBe(18_600n);
  });

  it("names a split party's charge by its project", () => {
    const split: ScheduleRow[] = [
      { ...RECURRING_FIXTURE[0], party_id: "servicer", project_id: "p1" } as ScheduleRow,
      { ...RECURRING_FIXTURE[0], party_id: "servicer", project_id: "p2" } as ScheduleRow,
    ];
    expect(scheduleActivity(split, "?preview=1").left.map((row) => row.href)).toEqual([
      "/recurring/expense/servicer?preview=1&project=p1",
      "/recurring/expense/servicer?preview=1&project=p2",
    ]);
  });

  it("puts the month's one-off lines in חד-פעמי, newest first, income as money in", () => {
    const once = onceActivity(LINES, "") ?? [];
    expect(once.map((row) => row.title)).toEqual(["Oakridge Lumber", "Juniper Ct closing", "Northstar Fuel", "Greenway Market"]);
    expect(once[1]).toMatchObject({ mark: "once", income: true, minor: 504_000n, href: "/transactions/t-sale" });
    expect(once[0]?.meta).toBe("09/10 · Birch Lane");
  });

  it("shows a loan payment split into parts as one row at the bank line's amount (FLOW-1438)", () => {
    const [base] = LINES;
    if (base == null) throw new Error("sample");
    const amounts = [80_000n, 84_000n, 60_000n];
    const parts = (["interest", "escrow", "principal"] as const).map((part, index) => ({
      ...base,
      transaction_id: "t-mortgage",
      part,
      description: "Harbor Servicing",
      supplier_name: "Harbor Servicing",
      amount_minor: amounts[index] ?? 0n,
    }));
    const once = onceActivity([...parts, ...LINES], "") ?? [];
    const mortgage = once.filter((row) => row.title === "Harbor Servicing");
    expect(mortgage).toHaveLength(1);
    expect(mortgage[0]).toMatchObject({ minor: 224_000n, href: "/transactions/t-mortgage" });
    // Parts that count in different groups, or on different sides, stay apart.
    const [interest, escrow, principal] = parts;
    if (interest == null || escrow == null || principal == null) throw new Error("parts");
    const apart = mergeLoanParts([interest, { ...escrow, recurring: true }, { ...principal, side: "in" }]);
    expect(apart).toHaveLength(3);
    // A line that is not split is as it was, and the merge leaves its input as it was.
    expect(mergeLoanParts(LINES)).toEqual(LINES);
    expect(parts[0]?.amount_minor).toBe(80_000n);
  });

  it("keeps two split loan payments apart when their parts are interleaved with a plain line (FLOW-1438)", () => {
    const [base] = LINES;
    if (base == null) throw new Error("sample");
    const part = (id: string, name: string, partName: string, amount: bigint) => ({
      ...base,
      transaction_id: id,
      part: partName,
      description: name,
      supplier_name: name,
      amount_minor: amount,
    });
    const lines = [
      part("t-elm", "Elm Servicing", "interest", 80_000n),
      base,
      part("t-oak", "Oak Servicing", "escrow", 10_000n),
      part("t-elm", "Elm Servicing", "principal", 60_000n),
      part("t-elm", "Elm Servicing", "fees", -5_000n),
      part("t-oak", "Oak Servicing", "interest", 20_000n),
    ];
    const once = onceActivity(lines, "") ?? [];
    // A negative part reduces the row. Each payment stays where its first part was.
    expect(once.map((row) => [row.title, row.minor, row.href])).toEqual([
      ["Elm Servicing", 135_000n, "/transactions/t-elm"],
      ["Oakridge Lumber", 118_000n, "/transactions/t-lumber"],
      ["Oak Servicing", 30_000n, "/transactions/t-oak"],
    ]);
    expect(lines[0]?.amount_minor).toBe(80_000n);
    expect(lines[4]?.amount_minor).toBe(-5_000n);
  });

  it("hides חד-פעמי while the server does not say which lines are recurring (BUILD-PLAN §5)", () => {
    expect(onceActivity(homeActivityLines(MONTH, { flag: false }), "")).toBeNull();
    expect(groupsFor("all", homeActivityLines(MONTH, { flag: false })).map((group) => group.id)).toEqual(["left", "paid"]);
  });

  it("shows three groups on הכול, two on קבועים and one on נותר לשלם", () => {
    expect(groupsFor("all").map((group) => group.id)).toEqual(["left", "paid", "once"]);
    expect(groupsFor("fixed").map((group) => group.id)).toEqual(["left", "paid"]);
    expect(groupsFor("left").map((group) => group.id)).toEqual(["left"]);
  });

  it("totals each group's money out and in, in the base currency only", () => {
    const [left, paid, once] = groupsFor("all");
    expect(left).toMatchObject({ outMinor: 18_600n + 21_200n + 31_000n + 13_000n + 8_800n + 3_600n, inMinor: 165_000n });
    expect(paid).toMatchObject({ outMinor: 14_200n + 8_400n + 6_500n, inMinor: 210_000n + 185_000n });
    expect(once).toMatchObject({ outMinor: 147_200n, inMinor: 504_000n });
    const euro = activityGroups({ schedule: RECURRING_FIXTURE, lines: [], filter: "left", base: "EUR", search: "" });
    expect(euro[0]).toMatchObject({ outMinor: 0n, inMinor: 0n });
  });

  it("drops a group with no rows, and adds nothing for a read still out", () => {
    expect(activityGroups({ schedule: null, lines: null, filter: "all", base: "USD", search: "" })).toEqual([]);
    expect(activityGroups({ schedule: [], lines: LINES, filter: "all", base: "USD", search: "" }).map((group) => group.id)).toEqual(["once"]);
  });
});

function renderActivity(activity: Partial<HomeActivityData>, filter: ActivityFilter = "all", onFilter = vi.fn()) {
  const data: HomeActivityData = { schedule: RECURRING_FIXTURE, scheduleFailed: false, lines: LINES, linesFailed: false, onRetry: vi.fn(), ...activity };
  renderWithProviders(
    <HomeActivity activity={data} filter={filter} onFilter={onFilter} markRef={() => undefined} docked={false} base="USD" search="" recurringHref="/recurring" />,
  );
  return data;
}

describe("HomeActivity", () => {
  it("heads each group with its count and total, and says a late charge in words", () => {
    renderActivity({});
    expect(screen.getByRole("heading", { name: "נותר לשלם" }).nextElementSibling?.textContent).toBe("7 · $962 לתשלום · +$1,650 להיכנס");
    expect(screen.getByRole("heading", { name: "חד-פעמי" }).nextElementSibling?.textContent).toBe("4 · $1,472 יצא · +$5,040 נכנס");
    expect(screen.getAllByText("באיחור")).toHaveLength(2);
    // FLOW-1409: the ring is the only red; the words stay muted.
    expect(document.querySelectorAll(".ui-status-mark-late")).toHaveLength(2);
    expect(document.querySelector(".ui-row-tone-warning")).toBeNull();
    expect(screen.getByRole("link", { name: "כל הקבועים" })).toHaveAttribute("href", "/recurring");
  });

  it("picks a filter from its radio group", () => {
    const onFilter = vi.fn();
    renderActivity({}, "all", onFilter);
    fireEvent.click(screen.getByRole("radio", { name: "נותר לשלם" }));
    expect(onFilter).toHaveBeenCalledWith("left");
  });

  it("says a failed schedule read, with a retry", () => {
    const data = renderActivity({ schedule: null, scheduleFailed: true });
    expect(screen.getByText("רשימת התנועות לא נטענה")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "נסו שוב" }));
    expect(data.onRetry).toHaveBeenCalled();
  });

  it("says an empty month in words", () => {
    renderActivity({ schedule: [], lines: [] });
    expect(screen.getByText("עוד אין תנועות החודש")).toBeInTheDocument();
  });

  // FLOW-1086: the swipe has a keyboard and screen-reader path.
  it("takes a row out of the month and puts it back with a named button a keyboard reaches", () => {
    function Harness() {
      const [skipped, setSkipped] = useState<ReadonlySet<string>>(new Set());
      const move = (key: string | undefined, out: boolean) => {
        if (key == null) return;
        setSkipped((was) => {
          const next = new Set(was);
          if (out) next.add(key);
          else next.delete(key);
          return next;
        });
      };
      const skip: ActivitySkip = {
        skipped,
        monthLabel: "נובמבר",
        onSkip: (row) => { move(row.forecastKey, true); },
        onRestore: (row) => { move(row.forecastKey, false); },
        peek: false,
        onPeeked: () => undefined,
      };
      const data: HomeActivityData = { schedule: RECURRING_FIXTURE, scheduleFailed: false, lines: LINES, linesFailed: false, onRetry: vi.fn() };
      return <HomeActivity activity={data} filter="all" onFilter={vi.fn()} markRef={() => undefined} docked={false} base="USD" search="" recurringHref="/recurring" skip={skip} />;
    }
    renderWithProviders(<Harness />);
    const out = screen.getByRole("button", { name: "לא החודש: Keystone Mutual" });
    expect(out).not.toHaveAttribute("tabindex", "-1");
    out.focus();
    expect(out).toHaveFocus();
    fireEvent.click(out);
    const skippedGroup = screen.getByRole("region", { name: "הוצא מהצפי" });
    expect(within(skippedGroup).getByText("Keystone Mutual")).toBeInTheDocument();
    const back = within(skippedGroup).getByRole("button", { name: "החזרה לצפי: Keystone Mutual" });
    back.focus();
    expect(back).toHaveFocus();
    fireEvent.click(back);
    expect(screen.queryByRole("region", { name: "הוצא מהצפי" })).toBeNull();
    expect(within(screen.getByRole("region", { name: "נותר לשלם" })).getByText("Keystone Mutual")).toBeInTheDocument();
  });
});

describe("a past month's activity (FLOW-1056)", () => {
  const pastFor = (filter: ActivityFilter, lines: typeof LINES | null = LINES) => pastActivityGroups({ lines, filter, base: "USD", search: "" });

  it("groups the month's lines by the server's flag: recurring as קבועים (paid), one-off as חד-פעמי", () => {
    const [fixed, once] = pastFor("all");
    expect(fixed).toMatchObject({ id: "fixed", title: "קבועים", outMinor: 14_200n, inMinor: 210_000n, due: false });
    expect(fixed?.rows.map((row) => row.title)).toEqual(["Bayside Water Utility", "Birch Lane rent"]);
    expect(fixed?.rows.every((row) => row.mark === "paid")).toBe(true);
    expect(once).toMatchObject({ id: "once", title: "חד-פעמי", outMinor: 147_200n, inMinor: 504_000n });
    expect(once?.rows.every((row) => row.mark === "once")).toBe(true);
  });

  it("shows one group for קבועים and חד-פעמי, and nothing for a read still out", () => {
    expect(pastFor("fixed").map((group) => group.id)).toEqual(["fixed"]);
    expect(pastFor("once").map((group) => group.id)).toEqual(["once"]);
    expect(pastFor("all", null)).toEqual([]);
  });

  it("keeps every line in one group while the server does not say which are recurring", () => {
    const unflagged = homeActivityLines(MONTH, { flag: false });
    expect(pastFor("all", unflagged).map((group) => [group.id, group.rows.length])).toEqual([["lines", 6]]);
  });

  it("reads a current month's filter it does not have as הכול", () => {
    expect(monthFilter("left", true)).toBe("all");
    expect(monthFilter("once", false)).toBe("all");
    expect(monthFilter("once", true)).toBe("once");
  });

  function renderPast(over: Partial<HomeActivityData> = {}) {
    const data: HomeActivityData = { schedule: null, scheduleFailed: false, lines: LINES, linesFailed: false, onRetry: vi.fn(), past: { more: true }, ...over };
    renderWithProviders(
      <HomeActivity
        activity={data}
        filter="left"
        onFilter={vi.fn()}
        markRef={() => undefined}
        docked={false}
        base="USD"
        search=""
        recurringHref="/recurring"
        close={{ name: "אוקטובר", inMinor: 3_276_500n, outMinor: 6_694_000n, linesHref: "/cash/2026-10/out" }}
      />,
    );
  }

  it("titles the list with the month and how it finished, filters with חד-פעמי, and ends with the month's lines", () => {
    renderPast();
    const title = screen.getByRole("heading", { name: "הפעילות באוקטובר" });
    expect(title.nextElementSibling?.textContent).toBe("נכנס $32,765 · יצא $66,940");
    expect(screen.queryByRole("radio", { name: "נותר לשלם" })).toBeNull();
    expect(screen.getByRole("radio", { name: "הכול" })).toHaveAttribute("aria-checked", "true");
    expect(screen.getByRole("radio", { name: "חד-פעמי" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "כל התנועות באוקטובר" })).toHaveAttribute("href", "/cash/2026-10/out");
    expect(screen.queryByRole("link", { name: "כל הקבועים" })).toBeNull();
  });

  it("says a past month with no lines in words, and loads with skeleton rows", () => {
    renderPast({ lines: [], past: { more: false } });
    expect(screen.getByText("אין תנועות באוקטובר")).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "כל התנועות באוקטובר" })).toBeNull();
  });
});
