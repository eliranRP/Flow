import { fireEvent, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { renderWithProviders } from "../test-render";
import { shiftMonthKey } from "../period";
import { HEBREW_MONTHS, israelToday } from "../ui/date-math";
import { MonthDrawer } from "./month-drawer";

const rpc = vi.hoisted(() => ({
  impl: (_name: string, _args?: unknown): Promise<{ data: unknown; error: { message: string } | null }> =>
    Promise.resolve({ data: null, error: null }),
}));

vi.mock("../lib/supabase", () => ({
  getSupabase: () => ({
    rpc: (name: string, args?: unknown) => rpc.impl(name, args),
  }),
}));

// FLOW-1378: the drawer reads today, and its cells depend on the month (the months after today, a March
// that must already have passed). Every test runs on the same pinned day, in a month with months on both sides
// of it, so the file passes in any month; a test that needs another day pins its own with `pinClock`.
const NOW = "2026-10-15T09:00:00+03:00";
const year = 2026;
const currentKey = "2026-10";

function pinClock(iso = NOW) {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date(iso));
}

// Invented figures only: two months with data this year, one before the books' first month.
function yearMonths(y: number) {
  return {
    basis: "paid",
    base_currency: "ILS",
    months: [
      { month: `${String(y)}-03-01`, by_currency: [{ currency: "ILS", in_minor: 500_000, out_minor: 300_000, net_minor: 200_000, profit_minor: 0, excluded_count: 0, excluded_in_minor: 0, excluded_out_minor: 0, not_in_profit_categories: [] }] },
    ],
  };
}

function renderDrawer(props: Partial<Parameters<typeof MonthDrawer>[0]> = {}, impl?: typeof rpc.impl) {
  const onPick = vi.fn();
  const onOpenChange = vi.fn();
  rpc.impl = impl ?? ((name) => Promise.resolve({ data: name === "cash_year_months" ? yearMonths(year) : null, error: null }));
  renderWithProviders(
    <MonthDrawer
      open
      onOpenChange={onOpenChange}
      selectedKey={currentKey}
      firstKey={`${String(year)}-03`}
      base="ILS"
      onPick={onPick}
      {...props}
    />,
  );
  return { onPick, onOpenChange };
}

beforeEach(() => {
  pinClock();
  rpc.impl = () => Promise.resolve({ data: null, error: null });
});

afterEach(() => {
  vi.useRealTimers();
});

describe("MonthDrawer (FLOW-364)", () => {
  it("opens on the year with twelve months, the selected one marked", async () => {
    renderDrawer();
    expect(await screen.findByRole("dialog", { name: "בחירת חודש" })).toBeInTheDocument();
    const cells = screen.getAllByRole("button").filter((node) => node.classList.contains("ui-month-cell"));
    expect(cells).toHaveLength(12);
    const selected = cells.find((cell) => cell.getAttribute("aria-current") === "date");
    expect(selected).toBeDefined();
  });

  it("disables the months after today, and shows them as not yet", async () => {
    renderDrawer();
    await screen.findByRole("dialog", { name: "בחירת חודש" });
    const cells = Array.from(document.querySelectorAll<HTMLButtonElement>(".ui-month-cell"));
    const future = cells.filter((cell) => cell.classList.contains("ui-month-cell-future"));
    expect(future.length).toBe(12 - Number(currentKey.slice(5, 7)));
    for (const cell of future) {
      expect(cell).toBeDisabled();
      expect(within(cell).getByText("עוד לא")).toBeInTheDocument();
    }
  });

  it("draws no year arrows when the books hold one year, and a month picked closes nothing itself (FLOW-958)", async () => {
    const { onPick } = renderDrawer();
    await screen.findByRole("dialog", { name: "בחירת חודש" });
    expect(screen.queryByRole("button", { name: "שנה הבאה" })).toBeNull();
    expect(screen.queryByRole("button", { name: "שנה קודמת" })).toBeNull();
    fireEvent.click(await screen.findByRole("button", { name: /^מרץ, .* נטו$/ }));
    expect(onPick).toHaveBeenCalledWith(`${String(year)}-03`);
  });

  // FLOW-1378: next month is in this year, and in December and January it is the next year's January and February.
  it.each(["2026-10-15T09:00:00+03:00", "2026-12-15T09:00:00+02:00", "2027-01-01T00:30:00+02:00"])("picks next month like any month, and shows it as צפי once picked (FLOW-1056), on %s", async (day) => {
    pinClock(day);
    const today = israelToday().slice(0, 7);
    const nextKey = shiftMonthKey(today, 1);
    const nextName = HEBREW_MONTHS[Number(nextKey.slice(5, 7)) - 1] ?? "";
    const { onPick } = renderDrawer({ withForecast: true, selectedKey: today, initialYear: Number(nextKey.slice(0, 4)) });
    await screen.findByRole("dialog", { name: "בחירת חודש" });
    const next = screen.getByRole("button", { name: `${nextName}, צפי` });
    expect(next).toHaveClass("ui-month-cell-forecast");
    expect(next).not.toBeDisabled();
    fireEvent.click(next);
    expect(onPick).toHaveBeenCalledWith(nextKey);
  });

  it("marks next month selected when Home shows it, with no net", async () => {
    const nextKey = shiftMonthKey(currentKey, 1);
    const nextName = HEBREW_MONTHS[Number(nextKey.slice(5, 7)) - 1] ?? "";
    renderDrawer({ withForecast: true, selectedKey: nextKey });
    await screen.findByRole("dialog", { name: "בחירת חודש" });
    const cell = screen.getByRole("button", { name: `${nextName}, צפי` });
    expect(cell).toHaveAttribute("aria-current", "date");
    expect(within(cell).getByText("צפי")).toBeInTheDocument();
  });

  it("disables the later year on the current year when the books start a year before", async () => {
    renderDrawer({ firstKey: `${String(year - 1)}-06` });
    await screen.findByRole("dialog", { name: "בחירת חודש" });
    expect(screen.getByRole("button", { name: "שנה הבאה" })).toHaveAttribute("aria-disabled", "true");
    expect(screen.getByRole("button", { name: "שנה קודמת" })).not.toHaveAttribute("aria-disabled");
  });

  it("shows Home's month in the figure box, and סגירה closes the drawer (FLOW-1052)", async () => {
    const { onOpenChange, onPick } = renderDrawer({ figure: { label: "תזרים צפוי לסוף נובמבר", minor: 1_250_000n, sub: "הערכה · לפי קבועים וחשבוניות פתוחות" } });
    await screen.findByRole("dialog", { name: "בחירת חודש" });
    const box = document.querySelector<HTMLElement>(".ui-month-drawer-figure");
    if (box == null) throw new Error("no figure box");
    expect(within(box).getByText("תזרים צפוי לסוף נובמבר")).toBeInTheDocument();
    expect(box.querySelector("bdi")?.textContent).toBe("₪12,500");
    fireEvent.click(screen.getByRole("button", { name: "סגירה" }));
    expect(onOpenChange).toHaveBeenCalledWith(false);
    expect(onPick).not.toHaveBeenCalled();
  });

  it("shows a skeleton in each month's net while the year is read, never ₪0 (FLOW-1139)", async () => {
    renderDrawer({}, () => new Promise(() => undefined));
    await screen.findByRole("dialog", { name: "בחירת חודש" });
    const cells = Array.from(document.querySelectorAll<HTMLButtonElement>(".ui-month-cell"));
    const read = cells.filter((cell) => cell.classList.contains("ui-month-cell-data") || cell.classList.contains("ui-month-cell-selected"));
    expect(read.length).toBeGreaterThan(0);
    for (const cell of read) {
      expect(cell.querySelector(".ui-month-cell-skel")).not.toBeNull();
      expect(cell.textContent).not.toContain("₪");
    }
  });

  it("shows a dash in each month's net when the year's read failed (FLOW-1139)", async () => {
    renderDrawer({}, () => Promise.resolve({ data: null, error: { message: "failed" } }));
    await screen.findByRole("dialog", { name: "בחירת חודש" });
    const march = await screen.findByRole("button", { name: "מרץ" });
    await within(march).findByText("—");
    expect(march.querySelector(".ui-month-cell-skel")).toBeNull();
  });

  it("draws no figure box without a figure", async () => {
    renderDrawer();
    await screen.findByRole("dialog", { name: "בחירת חודש" });
    expect(document.querySelector(".ui-month-drawer-figure")).toBeNull();
  });
});
