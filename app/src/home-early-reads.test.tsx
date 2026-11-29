import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { renderHook, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { CASH_MONTHS } from "./cash";
import { startHomeReads } from "./home-early-reads";
import { defaultPeriod } from "./period";
import { BooksProvider, useDashboardQuery } from "./use-books";
import { useMonthForecastQuery } from "./month-forecast-query";
import { useCashLinesQuery, useCashMonthsQuery, HOME_LINES_PAGE } from "./use-cash";
import { israelToday } from "./ui/date-math";

type Db = {
  session: boolean;
  calls: Array<{ name: string; args: unknown }>;
  sessionReads: number;
  /** A cash_months answer's base currency; null leaves it out. */
  base: string | null;
  /** Holds the cash_months answer until it settles. */
  hold: Promise<void> | null;
};
const db = vi.hoisted((): Db => ({ session: true, calls: [], sessionReads: 0, base: "ILS", hold: null }));

vi.mock("./lib/supabase", () => ({
  getSupabase: () => ({
    auth: {
      getSession: () => {
        db.sessionReads += 1;
        return Promise.resolve({ data: { session: db.session ? { access_token: "t" } : null } });
      },
    },
    rpc: (name: string, args?: unknown) => {
      db.calls.push({ name, args });
      const data = name === "cash_months" ? { read: name, base_currency: db.base }
        : name === "month_forecast" ? { month: "m", base: "ILS", build: { items: [], income: [], expense: [], moved: [], small: [], incomeTotal: 0, expenseTotal: 0, changed: 0 }, overrides: [] }
        : name === "cash_month_lines" ? { read: name, lines: [], has_more: false }
        : { read: name };
      const answer = Promise.resolve({ data, error: null });
      return name === "cash_months" && db.hold != null ? db.hold.then(() => answer) : answer;
    },
  }),
}));

vi.mock("./wait-for-session", () => ({ waitForAccessToken: () => Promise.resolve() }));

vi.mock("./load-read-schemas", () => ({
  preloadReadSchemas: () => undefined,
  loadReadSchemas: () => Promise.resolve({
    dashboardSchema: { parse: (data: unknown) => data },
    cashMonthsSchema: { parse: (data: unknown) => data },
    cashLinesSchema: { parse: (data: unknown) => data },
  }),
}));

function client() {
  return new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: 60_000 } } });
}

async function settled(queryClient: QueryClient) {
  await waitFor(() => {
    expect(queryClient.isFetching()).toBe(0);
  });
}

beforeEach(() => {
  db.session = true;
  db.calls = [];
  db.sessionReads = 0;
  db.base = "ILS";
  db.hold = null;
});

describe("startHomeReads (FLOW-1115)", () => {
  it("sends Home's cash months, P&L and month forecast reads at once, then the two lists once the base currency is known (FLOW-1353)", async () => {
    const queryClient = client();
    let release: () => void = () => undefined;
    db.hold = new Promise<void>((resolve) => { release = resolve; });
    startHomeReads(queryClient, { pathname: "/", search: "" });
    await waitFor(() => {
      expect(db.calls.map((call) => call.name)).toEqual(["cash_months", "get_dashboard", "month_forecast"]);
    });
    // cash_months has not answered: no base currency, so no lists yet.
    await new Promise((resolve) => { setTimeout(resolve, 20); });
    expect(db.calls.some((call) => call.name === "cash_month_lines")).toBe(false);
    release();
    await waitFor(() => {
      expect(db.calls.filter((call) => call.name === "cash_month_lines")).toHaveLength(2);
    });
    await settled(queryClient);
    const month = israelToday().slice(0, 7);
    expect(db.calls).toEqual(expect.arrayContaining([
      { name: "cash_months", args: { p_months: CASH_MONTHS } },
      expect.objectContaining({ name: "get_dashboard" }),
      { name: "month_forecast", args: { p_month: month, p_today: israelToday() } },
    ]));
    expect(db.calls.filter((call) => call.name === "cash_month_lines").map((call) => call.args)).toEqual([
      { p_month: `${month}-01`, p_side: "in", p_currency: "ILS", p_limit: HOME_LINES_PAGE, p_offset: 0 },
      { p_month: `${month}-01`, p_side: "out", p_currency: "ILS", p_limit: HOME_LINES_PAGE, p_offset: 0 },
    ]);
    expect(db.calls).toHaveLength(5);
    expect(queryClient.getQueryData(["dashboard", "cash-months", "off", CASH_MONTHS])).toMatchObject({ read: "cash_months" });
    expect(queryClient.getQueryData(["dashboard", "off", defaultPeriod()])).toEqual({ read: "get_dashboard" });
  });

  it("starts the lists at once from a kept cash_months, in its currency, without waiting for the fresh answer", async () => {
    const queryClient = client();
    queryClient.setQueryData(["dashboard", "cash-months", "off", CASH_MONTHS], { read: "kept", base_currency: "USD" }, { updatedAt: Date.now() - 3_600_000 });
    db.hold = new Promise<void>(() => undefined);
    startHomeReads(queryClient, { pathname: "/", search: "" });
    await waitFor(() => {
      expect(db.calls.filter((call) => call.name === "cash_month_lines")).toHaveLength(2);
    });
    expect(db.calls.filter((call) => call.name === "cash_month_lines").map((call) => (call.args as { p_currency: string }).p_currency)).toEqual(["USD", "USD"]);
  });

  it("sends the forecast and the lists once each when Home's own queries mount (no second request)", async () => {
    const queryClient = client();
    startHomeReads(queryClient, { pathname: "/", search: "" });
    await waitFor(() => {
      expect(db.calls).toHaveLength(5);
    });
    await settled(queryClient);
    const month = israelToday().slice(0, 7);
    const wrapper = ({ children }: { children: ReactNode }) => (
      <QueryClientProvider client={queryClient}>
        <MemoryRouter initialEntries={["/"]}>
          <BooksProvider>{children}</BooksProvider>
        </MemoryRouter>
      </QueryClientProvider>
    );
    const { result } = renderHook(() => ({
      forecast: useMonthForecastQuery(month),
      linesIn: useCashLinesQuery(month, "in", "ILS", true, null, HOME_LINES_PAGE),
      linesOut: useCashLinesQuery(month, "out", "ILS", true, null, HOME_LINES_PAGE),
    }), { wrapper });
    await waitFor(() => {
      expect(result.current.forecast.data?.month).toBe("m");
      expect(result.current.linesIn.data?.pages).toHaveLength(1);
      expect(result.current.linesOut.data?.pages).toHaveLength(1);
    });
    expect(db.calls).toHaveLength(5);
  });

  it("reads neither the forecast nor the lists at boot on another month (?month=), and no lists without a base currency", async () => {
    startHomeReads(client(), { pathname: "/", search: "?month=2020-01" });
    await waitFor(() => {
      expect(db.calls).toHaveLength(2);
    });
    await new Promise((resolve) => { setTimeout(resolve, 20); });
    expect(db.calls.map((call) => call.name)).toEqual(["cash_months", "get_dashboard"]);
    db.calls = [];
    db.base = null;
    startHomeReads(client(), { pathname: "/", search: "" });
    await waitFor(() => {
      expect(db.calls.map((call) => call.name)).toEqual(["cash_months", "get_dashboard", "month_forecast"]);
    });
    await new Promise((resolve) => { setTimeout(resolve, 20); });
    expect(db.calls).toHaveLength(3);
  });

  it("Home's own queries pick the early reads up and send none of their own", async () => {
    const queryClient = client();
    startHomeReads(queryClient, { pathname: "/", search: "" });
    await waitFor(() => {
      expect(db.calls).toHaveLength(5);
    });
    await settled(queryClient);
    const wrapper = ({ children }: { children: ReactNode }) => (
      <QueryClientProvider client={queryClient}>
        <MemoryRouter initialEntries={["/"]}>
          <BooksProvider>{children}</BooksProvider>
        </MemoryRouter>
      </QueryClientProvider>
    );
    const { result } = renderHook(() => ({ cash: useCashMonthsQuery(), dashboard: useDashboardQuery() }), { wrapper });
    await waitFor(() => {
      expect(result.current.cash.data).toMatchObject({ read: "cash_months" });
    });
    expect(result.current.dashboard.data).toEqual({ read: "get_dashboard" });
    expect(db.calls.filter((call) => call.name === "cash_months" || call.name === "get_dashboard")).toHaveLength(2);
  });

  it("reads nothing off Home, in a preview, or without a session", async () => {
    startHomeReads(client(), { pathname: "/projects", search: "" });
    startHomeReads(client(), { pathname: "/", search: "?preview=loading" });
    expect(db.sessionReads).toBe(0);
    db.session = false;
    startHomeReads(client(), { pathname: "/", search: "" });
    await waitFor(() => {
      expect(db.sessionReads).toBe(1);
    });
    await new Promise((resolve) => {
      setTimeout(resolve, 0);
    });
    expect(db.calls).toEqual([]);
  });
});
