import { act, fireEvent, screen, waitFor } from "@testing-library/react";
import { onlineManager, QueryClient } from "@tanstack/react-query";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useForecastSkip, useHomeLateBillsQuery } from "./forecast-skip";
import { useMonthForecastQuery } from "./month-forecast-query";
import { renderWithProviders } from "./test-render";
import { israelToday } from "./ui/date-math";

// FLOW-1362: Home's late row is the missing bills less the skips in month_forecast's own answer (its overrides and its base currency).
const month = israelToday().slice(0, 7);
const late = (party: string) => ({
  supplier_id: party, supplier_name: party, party_id: party, party_name: party, direction: "expense", currency: "ILS",
  typical_amount_minor: 10_000, typical_day: 5, expected_by: `${month}-05`, months_seen: 3, project_id: null,
});
const skipA = { item_key: "party:expense:s-a:ILS", amount_minor: null, due_on: null, moved_out: true };

const db = vi.hoisted(() => ({
  calls: [] as string[],
  skipped: false,
  forecastHeld: null as Promise<void> | null,
  forecastFails: false,
}));

vi.mock("./lib/supabase", () => ({
  getSupabase: () => ({
    rpc: (name: string) => {
      db.calls.push(name);
      type Answer = { data: unknown; error: { message: string } | null };
      const ok = (data: unknown): Promise<Answer> => Promise.resolve({ data, error: null });
      if (name === "missing_bills") return ok([late("s-a"), late("s-b")]);
      if (name === "set_forecast_item") { db.skipped = true; return ok(null); }
      if (name === "month_forecast") {
        const answer: Promise<Answer> = db.forecastFails
          ? Promise.resolve({ data: null, error: { message: "down" } })
          : ok({
            month, base: "ILS", overrides: db.skipped ? [skipA] : [],
            build: { items: [], income: [], expense: [], moved: [], small: [], incomeTotal: 0, expenseTotal: 0, changed: 0 },
          });
        return db.forecastHeld == null ? answer : db.forecastHeld.then(() => answer);
      }
      return ok([]);
    },
  }),
}));

vi.mock("./load-read-schemas", () => ({
  preloadReadSchemas: () => undefined,
  loadReadSchemas: () => Promise.resolve({ missingBillsSchema: { parse: (data: unknown) => data } }),
}));

const draws: string[] = [];
function HomeLate() {
  const forecast = useMonthForecastQuery(month, true);
  const { data } = useHomeLateBillsQuery(forecast, true);
  const skip = useForecastSkip(month, "החודש", forecast.data?.overrides ?? null);
  const shown = data == null ? "none" : data.map((bill) => bill.party_id).join(",");
  draws.push(shown);
  return (
    <>
      <p data-testid="late">{shown}</p>
      <button type="button" onClick={() => { skip.set("party:expense:s-a:ILS", true, "ספק א"); }}>skip</button>
    </>
  );
}
const shown = () => screen.getByTestId("late").textContent;

beforeEach(() => {
  db.calls = [];
  db.skipped = false;
  db.forecastHeld = null;
  db.forecastFails = false;
  draws.length = 0;
});
afterEach(() => { onlineManager.setOnline(true); });

describe("useHomeLateBillsQuery (FLOW-1362)", () => {
  it("draws the late row once, at its final count, when month_forecast answers: no overrides or currency read of its own", async () => {
    let release: () => void = () => undefined;
    db.forecastHeld = new Promise<void>((resolve) => { release = resolve; });
    // The month's skip is in the forecast's answer, not in a read of its own.
    db.skipped = true;
    renderWithProviders(<HomeLate />);
    await waitFor(() => { expect(db.calls).toContain("missing_bills"); });
    // The bills are in and the forecast is not: no list yet, so no late row draws.
    await act(async () => { await new Promise((resolve) => setTimeout(resolve, 30)); });
    expect(shown()).toBe("none");
    await act(async () => { release(); await Promise.resolve(); });
    await waitFor(() => { expect(shown()).toBe("s-b"); });
    // Never the whole list first: the row draws once, at its final count.
    expect(draws.filter((entry) => entry !== "none")).toEqual(["s-b"]);
    expect(db.calls).not.toContain("forecast_overrides_for");
    expect(db.calls).not.toContain("mcp_company_loan_currency");
    expect(db.calls.filter((name) => name === "month_forecast")).toHaveLength(1);
  });

  it("gives every late item when month_forecast fails (an error never hides an alert)", async () => {
    db.forecastFails = true;
    renderWithProviders(<HomeLate />);
    await waitFor(() => { expect(shown()).toBe("s-a,s-b"); });
  });

  it("gives every late item offline, when the forecast read is paused and never ran", async () => {
    onlineManager.setOnline(false);
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    client.setQueryData(["missing-bills", "off"], [late("s-a"), late("s-b")]);
    renderWithProviders(<HomeLate />, { client });
    await waitFor(() => { expect(shown()).toBe("s-a,s-b"); });
  });

  it("a skip still takes the item out of the late row, once the month's answer is read again after the write", async () => {
    renderWithProviders(<HomeLate />);
    await waitFor(() => { expect(shown()).toBe("s-a,s-b"); });
    fireEvent.click(screen.getByRole("button", { name: "skip" }));
    await waitFor(() => { expect(db.calls).toContain("set_forecast_item"); });
    await waitFor(() => { expect(shown()).toBe("s-b"); }, { timeout: 5000 });
    expect(db.calls).not.toContain("forecast_overrides_for");
    expect(db.calls.filter((name) => name === "month_forecast")).toHaveLength(2);
  });
});
