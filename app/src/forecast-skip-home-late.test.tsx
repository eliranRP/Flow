import { act, fireEvent, screen, waitFor } from "@testing-library/react";
import { useState } from "react";
import { onlineManager, QueryClient } from "@tanstack/react-query";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { missingBillsQueryOptions } from "./forecast";
import { useCompanyCurrency } from "./company-currency";
import { useForecastOverrides, useForecastSkip, useHomeLateBillsQuery, useLateBillsQuery } from "./forecast-skip";
import { useMonthForecastQuery } from "./month-forecast-query";
import { createQueryClient } from "./query-client";
import { renderWithProviders } from "./test-render";
import { israelToday } from "./ui/date-math";

// FLOW-1362: Home's late row is the missing bills less the skips in month_forecast's own answer (its overrides and its base currency).
const month = israelToday().slice(0, 7);
const late = (party: string, currency = "ILS") => ({
  supplier_id: party, supplier_name: party, party_id: party, party_name: party, direction: "expense", currency,
  typical_amount_minor: 10_000, typical_day: 5, expected_by: `${month}-05`, months_seen: 3, project_id: null,
});
const skipA = { item_key: "party:expense:s-a:ILS", amount_minor: null, due_on: null, moved_out: true };

const db = vi.hoisted(() => ({
  calls: [] as string[],
  skipped: false,
  forecastHeld: null as Promise<void> | null,
  forecastFails: false,
  base: "ILS",
  skippedKey: "party:expense:s-a:ILS",
}));

vi.mock("./lib/supabase", () => ({
  getSupabase: () => ({
    rpc: (name: string) => {
      db.calls.push(name);
      type Answer = { data: unknown; error: { message: string } | null };
      const ok = (data: unknown): Promise<Answer> => Promise.resolve({ data, error: null });
      if (name === "missing_bills") return ok([late("s-a", db.base), late("s-b", db.base)]);
      if (name === "set_forecast_item") { db.skipped = true; return ok(null); }
      if (name === "forecast_overrides_for") return ok(db.skipped ? [{ ...skipA, item_key: db.skippedKey }] : []);
      if (name === "month_forecast") {
        const answer: Promise<Answer> = db.forecastFails
          ? Promise.resolve({ data: null, error: { message: "down" } })
          : ok({
            month, base: db.base, overrides: db.skipped ? [{ ...skipA, item_key: db.skippedKey }] : [],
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
  db.base = "ILS";
  db.skippedKey = "party:expense:s-a:ILS";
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

  it("FLOW-1364: missing_bills already answered at boot (before the forecast) still draws the late row once, at its final count", async () => {
    let release: () => void = () => undefined;
    db.forecastHeld = new Promise<void>((resolve) => { release = resolve; });
    db.skipped = true;
    const client = createQueryClient();
    // The boot's own read, started the way home-early-reads.ts starts it, and answered before Home mounts.
    await client.query(missingBillsQueryOptions("off"));
    expect(db.calls.filter((name) => name === "missing_bills")).toHaveLength(1);
    renderWithProviders(<HomeLate />, { client });
    await act(async () => { await new Promise((resolve) => setTimeout(resolve, 30)); });
    expect(shown()).toBe("none");
    await act(async () => { release(); await Promise.resolve(); });
    await waitFor(() => { expect(shown()).toBe("s-b"); });
    expect(draws.filter((entry) => entry !== "none")).toEqual(["s-b"]);
    // One request: Home's hook took the boot read.
    expect(db.calls.filter((name) => name === "missing_bills")).toHaveLength(1);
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

  // The screens after Home (recurring, the charge's skip switch, the project page) read the month's overrides and the
  // company currency through their own hooks, and found both warm in the cache after Home on main.
  function NextScreen() {
    const overrides = useForecastOverrides(month, true);
    const base = useCompanyCurrency();
    const lateBills = useLateBillsQuery(true);
    const firstDraw = `${overrides.data == null ? "none" : skippedKeysOf(overrides.data)}|${base}|${lateBills.data == null ? "none" : lateBills.data.map((bill) => bill.party_id).join(",")}`;
    nextDraws.push(firstDraw);
    return <p data-testid="next">{firstDraw}</p>;
  }
  const skippedKeysOf = (rows: readonly { item_key: string; moved_out: boolean }[]) => rows.filter((row) => row.moved_out).map((row) => row.item_key).join(";");
  const nextDraws: string[] = [];
  function HomeThenNext() {
    const [next, setNext] = useState(false);
    return (
      <>
        <HomeLate />
        <button type="button" onClick={() => { setNext(true); }}>next</button>
        {next ? <NextScreen /> : null}
      </>
    );
  }
  const openNext = async (expected: string) => {
    renderWithProviders(<HomeThenNext />, { client: createQueryClient() });
    await waitFor(() => { expect(shown()).toBe(expected); });
    nextDraws.length = 0;
    db.calls = [];
    fireEvent.click(screen.getByRole("button", { name: "next" }));
    await screen.findByTestId("next");
    await act(async () => { await new Promise((resolve) => setTimeout(resolve, 30)); });
  };

  it("after a cold Home, the next screen finds the month's overrides and the currency in the cache: a skipped charge is quiet on its first draw, with no read of its own", async () => {
    db.skipped = true;
    await openNext("s-b");
    expect(nextDraws[0]).toBe("party:expense:s-a:ILS|ILS|s-b");
    expect(nextDraws).toEqual([nextDraws[0]]);
    expect(db.calls).not.toContain("forecast_overrides_for");
    expect(db.calls).not.toContain("mcp_company_loan_currency");
  });

  it("seeds the company's currency from the answer's base, so a USD company's skip is matched in USD", async () => {
    db.base = "USD";
    db.skipped = true;
    db.skippedKey = "party:expense:s-a:USD";
    await openNext("s-b");
    expect(nextDraws[0]).toBe("party:expense:s-a:USD|USD|s-b");
    expect(nextDraws).toEqual([nextDraws[0]]);
    expect(db.calls).not.toContain("forecast_overrides_for");
    expect(db.calls).not.toContain("mcp_company_loan_currency");
  });

  it("puts a newer answer over the seeded overrides, so a skip's refresh reaches the next screen too", async () => {
    await openNext("s-a,s-b");
    expect(nextDraws[0]).toBe("|ILS|s-a,s-b");
    fireEvent.click(screen.getByRole("button", { name: "skip" }));
    await waitFor(() => { expect(screen.getByTestId("next").textContent).toBe("party:expense:s-a:ILS|ILS|s-b"); }, { timeout: 5000 });
  });
});
