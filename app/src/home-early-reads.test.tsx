import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { renderHook, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { CASH_MONTHS } from "./cash";
import { startHomeReads } from "./home-early-reads";
import { resetShownCompanyForTests, setShownCompany } from "./lib/company-header";
import { defaultPeriod } from "./period";
import { BooksProvider, useDashboardQuery, useUnpaidQuery } from "./use-books";
import { unpaidMayBeOpen } from "./unpaid";
import { useMissingBillsQuery, useRecurringChangesQuery } from "./forecast";
import { useAmountChangesQuery } from "./amount-changes";
import { useJevBookingCountQuery } from "./jev-booking-count";
import { useMonthForecastQuery } from "./month-forecast-query";
import { useRecurringScheduleQuery } from "./recurring-schedule";
import { useMyCompaniesQuery } from "./team-queries";
import { useTransferMatchCountQuery } from "./transfer-match-count";
import { useCashLinesQuery, useCashMonthsQuery, HOME_LINES_PAGE } from "./use-cash";
import { useCashToDayQuery } from "./use-cash-to-day";
import { useUtilityRefundCountQuery } from "./utility-refund-count";
import { shiftMonthKey } from "./period";
import { israelToday } from "./ui/date-math";

type Db = {
  session: boolean;
  /** A session that carries no user. */
  noUser: boolean;
  calls: Array<{ name: string; args: unknown }>;
  sessionReads: number;
  /** A cash_months answer's base currency. */
  base: string;
  /** Holds the cash_months answer until it settles. */
  hold: Promise<void> | null;
  /** The role list_my_companies answers with. */
  role: string | null;
  /** FLOW-1392: get_dashboard says the company has open imported invoices (the flag is absent otherwise). */
  invoices: boolean;
};
const COMPANY = vi.hoisted(() => "11111111-1111-4111-8111-111111111111");
const db = vi.hoisted((): Db => ({ session: true, noUser: false, calls: [], sessionReads: 0, base: "ILS", hold: null, role: "owner", invoices: false }));

// The session's user: list_my_companies is keyed on it, at boot and in Home's own role checks.
vi.mock("./auth", () => ({ useAuth: () => ({ status: "authed", session: { user: { id: "u-1" } } }) }));

/**
 * Every read the boot starts on a cold current month, in the order it must send them (FLOW-1364, FLOW-1367: the company list is the sixth).
 * FLOW-1442: recurring_changes and recurring_amount_changes (FLOW-1441: last) are one read, recurring_changes_both, at recurring_changes' place.
 * FLOW-1392: list_unpaid is not one of them for a company whose dashboard carries no has_open_imported_invoices (see the tests for the flag on).
 */
const BOOT_ORDER = [
  "cash_months", "get_dashboard", "month_forecast", "cash_month_lines", "cash_month_lines",
  "list_my_companies",
  "missing_bills", "recurring_changes_both", "count_transfer_matches", "count_utility_refunds", "list_jev_bookings",
  "recurring_schedule", "cash_month_to_day",
];

vi.mock("./lib/supabase", () => ({
  getSupabase: () => ({
    auth: {
      getSession: () => {
        db.sessionReads += 1;
        return Promise.resolve({ data: { session: db.session ? (db.noUser ? { access_token: "t" } : { access_token: "t", user: { id: "u-1" } }) : null } });
      },
    },
    rpc: (name: string, args?: unknown) => {
      db.calls.push({ name, args });
      const data = name === "cash_months" ? { read: name, base_currency: db.base }
        : name === "month_forecast" ? { month: "m", base: "ILS", build: { items: [], income: [], expense: [], moved: [], small: [], incomeTotal: 0, expenseTotal: 0, changed: 0 }, overrides: [] }
        : name === "cash_month_lines" ? { read: name, lines: [], has_more: false }
        : name === "count_transfer_matches" ? 0
        : name === "count_utility_refunds" ? { not_refunded_count: 0, not_refunded_by_currency: [] }
        : name === "list_my_companies" ? { active_id: COMPANY, role: db.role, companies: [] }
        : name === "get_dashboard" ? { read: name, ...(db.invoices ? { has_open_imported_invoices: true } : {}) }
        : name === "recurring_changes_both" ? { changes: [], amount_changes: [] }
        : ["list_unpaid", "missing_bills", "recurring_changes", "recurring_amount_changes", "list_jev_bookings", "recurring_schedule"].includes(name) ? []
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
    cashToDaySchema: { parse: (data: unknown) => data },
    unpaidRowSchema: { array: () => ({ parse: (data: unknown) => data }) },
    missingBillsSchema: { parse: (data: unknown) => data },
    recurringChangesSchema: { parse: (data: unknown) => data },
    recurringAmountChangesSchema: { parse: (data: unknown) => data },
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
  db.noUser = false;
  db.calls = [];
  db.sessionReads = 0;
  db.base = "ILS";
  db.hold = null;
  db.role = "owner";
  db.invoices = false;
  // The phone knows a company for the user, as on any start after the first one.
  resetShownCompanyForTests();
  setShownCompany("u-1", COMPANY);
});

describe("startHomeReads (FLOW-1115)", () => {
  it("sends Home's cash months, P&L, month forecast and the two lists first, then the attention reads, without waiting for the base currency (FLOW-1362, FLOW-1364)", async () => {
    const queryClient = client();
    // cash_months is held and nothing is kept: the lists would have waited for it before FLOW-1362.
    db.hold = new Promise<void>(() => undefined);
    startHomeReads(queryClient, { pathname: "/", search: "" });
    await waitFor(() => {
      expect(db.calls.map((call) => call.name)).toEqual(BOOT_ORDER);
    });
    const month = israelToday().slice(0, 7);
    expect(db.calls).toEqual(expect.arrayContaining([
      { name: "cash_month_to_day", args: { p_month: `${shiftMonthKey(month, -1)}-01`, p_day: Number(israelToday().slice(8, 10)) } },
      { name: "cash_months", args: { p_months: CASH_MONTHS } },
      expect.objectContaining({ name: "get_dashboard" }),
      { name: "month_forecast", args: { p_month: month, p_today: israelToday() } },
    ]));
    // One request a side, in the books currency: p_currency is left out, the server's default.
    expect(db.calls.filter((call) => call.name === "cash_month_lines").map((call) => call.args)).toEqual([
      { p_month: `${month}-01`, p_side: "in", p_limit: HOME_LINES_PAGE, p_offset: 0 },
      { p_month: `${month}-01`, p_side: "out", p_limit: HOME_LINES_PAGE, p_offset: 0 },
    ]);
  });

  it("sends every boot read once, and keeps the answers under Home's keys", async () => {
    const queryClient = client();
    startHomeReads(queryClient, { pathname: "/", search: "" });
    await waitFor(() => {
      expect(db.calls).toHaveLength(BOOT_ORDER.length);
    });
    await settled(queryClient);
    expect(db.calls.map((call) => call.name)).toEqual(BOOT_ORDER);
    expect(queryClient.getQueryData(["dashboard", "cash-months", "off", CASH_MONTHS])).toMatchObject({ read: "cash_months" });
    expect(queryClient.getQueryData(["dashboard", "off", defaultPeriod()])).toEqual({ read: "get_dashboard" });
    // FLOW-1442: the 20% changes and the amount changes (a cold Home reads both on every month) are one request at boot, each key filled from its half.
    expect(db.calls.filter((call) => call.name === "recurring_changes_both")).toEqual([{ name: "recurring_changes_both", args: {} }]);
    expect(db.calls.some((call) => call.name === "recurring_changes" || call.name === "recurring_amount_changes")).toBe(false);
    expect(queryClient.getQueryData(["recurring-changes", "off"])).toEqual([]);
    expect(queryClient.getQueryData(["recurring-amount-changes", "off"])).toEqual([]);
    const month = israelToday().slice(0, 7);
    expect(queryClient.getQueryData(["breakdown-lines", "cash", "off", month, "in", null, null, HOME_LINES_PAGE])).toBeDefined();
  });

  it("sends the forecast and the lists once each when Home's own queries mount (no second request)", async () => {
    const queryClient = client();
    startHomeReads(queryClient, { pathname: "/", search: "" });
    await waitFor(() => {
      expect(db.calls).toHaveLength(BOOT_ORDER.length);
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
      linesIn: useCashLinesQuery(month, "in", null, true, null, HOME_LINES_PAGE),
      linesOut: useCashLinesQuery(month, "out", null, true, null, HOME_LINES_PAGE),
    }), { wrapper });
    await waitFor(() => {
      expect(result.current.forecast.data?.month).toBe("m");
      expect(result.current.linesIn.data?.pages).toHaveLength(1);
      expect(result.current.linesOut.data?.pages).toHaveLength(1);
    });
    expect(db.calls).toHaveLength(BOOT_ORDER.length);
  });

  it("reads neither the forecast, the lists nor the current-month attention reads at boot on another month (?month=)", async () => {
    startHomeReads(client(), { pathname: "/", search: "?month=2020-01" });
    await waitFor(() => {
      expect(db.calls).toHaveLength(7);
    });
    await new Promise((resolve) => { setTimeout(resolve, 20); });
    // The reads Home sends whatever the month still start, behind the figures (the two recurring lists as one read: FLOW-1442).
    expect(db.calls.map((call) => call.name)).toEqual([
      "cash_months", "get_dashboard", "list_my_companies", "recurring_changes_both", "count_transfer_matches", "count_utility_refunds", "list_jev_bookings",
    ]);
  });

  it("Home's own queries pick the early reads up and send none of their own", async () => {
    const queryClient = client();
    startHomeReads(queryClient, { pathname: "/", search: "" });
    await waitFor(() => {
      expect(db.calls).toHaveLength(BOOT_ORDER.length);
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

  it("Home's attention hooks pick the boot reads up: one request each, none of their own (FLOW-1364)", async () => {
    const queryClient = client();
    startHomeReads(queryClient, { pathname: "/", search: "" });
    await waitFor(() => {
      expect(db.calls).toHaveLength(BOOT_ORDER.length);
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
      changes: useRecurringChangesQuery(),
      amounts: useAmountChangesQuery(),
      transfers: useTransferMatchCountQuery(),
      utilities: useUtilityRefundCountQuery(),
      jev: useJevBookingCountQuery(),
      schedule: useRecurringScheduleQuery(true),
      sameDay: useCashToDayQuery(shiftMonthKey(month, -1), Number(israelToday().slice(8, 10)), true),
      missing: useMissingBillsQuery(true),
      companies: useMyCompaniesQuery(),
    }), { wrapper });
    await waitFor(() => {
      expect(result.current.changes.data).toEqual([]);
      expect(result.current.amounts.data).toEqual([]);
      expect(result.current.transfers.data).toBe(0);
      expect(result.current.utilities.data).toMatchObject({ notRefunded: 0 });
      expect(result.current.jev.data).toBe(0);
      expect(result.current.schedule.data).toEqual([]);
      expect(result.current.sameDay.data).toMatchObject({ read: "cash_month_to_day" });
      expect(result.current.missing.data).toEqual([]);
      expect(result.current.companies.data?.role).toBe("owner");
    });
    await settled(queryClient);
    expect(db.calls.map((call) => call.name)).toEqual(BOOT_ORDER);
  });

  it("a company without imported invoices sends no list_unpaid at boot, and none when Home's hook mounts (FLOW-1392)", async () => {
    const queryClient = client();
    startHomeReads(queryClient, { pathname: "/", search: "" });
    await waitFor(() => {
      expect(db.calls).toHaveLength(BOOT_ORDER.length);
    });
    await settled(queryClient);
    const wrapper = ({ children }: { children: ReactNode }) => (
      <QueryClientProvider client={queryClient}>
        <MemoryRouter initialEntries={["/"]}>
          <BooksProvider>{children}</BooksProvider>
        </MemoryRouter>
      </QueryClientProvider>
    );
    // Home's own hook: wanted only on the dashboard's flag, which is not there.
    const { result } = renderHook(() => {
      const dashboard = useDashboardQuery();
      return { dashboard, unpaid: useUnpaidQuery(unpaidMayBeOpen(dashboard.data)) };
    }, { wrapper });
    await waitFor(() => {
      expect(result.current.dashboard.data).toEqual({ read: "get_dashboard" });
    });
    await settled(queryClient);
    expect(result.current.unpaid.data).toBeUndefined();
    expect(result.current.unpaid.fetchStatus).toBe("idle");
    expect(db.calls.map((call) => call.name)).not.toContain("list_unpaid");
    // The default invalidate of "unpaid" (every write) finds no active unpaid read to send.
    await queryClient.invalidateQueries({ queryKey: ["unpaid"] });
    expect(db.calls.map((call) => call.name)).not.toContain("list_unpaid");
  });

  it("a company whose dashboard carries has_open_imported_invoices sends list_unpaid once at boot, behind get_dashboard, and Home's hook picks it up (FLOW-1392)", async () => {
    db.invoices = true;
    const queryClient = client();
    startHomeReads(queryClient, { pathname: "/", search: "" });
    await waitFor(() => {
      expect(db.calls).toHaveLength(BOOT_ORDER.length + 1);
    });
    await settled(queryClient);
    const names = db.calls.map((call) => call.name);
    expect([...names].sort()).toEqual([...BOOT_ORDER, "list_unpaid"].sort());
    expect(names.indexOf("list_unpaid")).toBeGreaterThan(names.indexOf("get_dashboard"));
    expect(db.calls.find((call) => call.name === "list_unpaid")?.args).toBeUndefined();
    expect(queryClient.getQueryData(["unpaid", "off"])).toEqual([]);
    const wrapper = ({ children }: { children: ReactNode }) => (
      <QueryClientProvider client={queryClient}>
        <MemoryRouter initialEntries={["/"]}>
          <BooksProvider>{children}</BooksProvider>
        </MemoryRouter>
      </QueryClientProvider>
    );
    const { result } = renderHook(() => {
      const dashboard = useDashboardQuery();
      return { dashboard, unpaid: useUnpaidQuery(unpaidMayBeOpen(dashboard.data)) };
    }, { wrapper });
    await waitFor(() => {
      expect(result.current.unpaid.data).toEqual([]);
    });
    await settled(queryClient);
    expect(db.calls.filter((call) => call.name === "list_unpaid")).toHaveLength(1);
  });

  it("a session with no user starts every boot read but list_my_companies, and rejects nothing unhandled", async () => {
    db.noUser = true;
    const queryClient = client();
    startHomeReads(queryClient, { pathname: "/", search: "" });
    await waitFor(() => {
      expect(db.calls).toHaveLength(BOOT_ORDER.length - 1);
    });
    await settled(queryClient);
    expect(db.calls.map((call) => call.name)).toEqual(BOOT_ORDER.filter((name) => name !== "list_my_companies"));
  });

  it("sends list_my_companies before every attention read, and after the figures and the two lists, never ahead of cash_months or get_dashboard (FLOW-1367)", async () => {
    const queryClient = client();
    db.hold = new Promise<void>(() => undefined);
    startHomeReads(queryClient, { pathname: "/", search: "" });
    await waitFor(() => {
      expect(db.calls).toHaveLength(BOOT_ORDER.length);
    });
    const names = db.calls.map((call) => call.name);
    const companies = names.indexOf("list_my_companies");
    expect(companies).toBe(5);
    for (const early of ["cash_months", "get_dashboard", "month_forecast", "cash_month_lines"]) expect(names.lastIndexOf(early)).toBeLessThan(companies);
    for (const late of ["missing_bills", "recurring_changes_both", "list_jev_bookings", "cash_month_to_day"]) expect(names.indexOf(late)).toBeGreaterThan(companies);
  });

  it("a phone that knows no company for the user starts the full boot set, in the same order as with a company (FLOW-1376)", async () => {
    setShownCompany("u-1", null);
    const queryClient = client();
    startHomeReads(queryClient, { pathname: "/", search: "" });
    await waitFor(() => {
      expect(db.calls).toHaveLength(BOOT_ORDER.length);
    });
    await settled(queryClient);
    expect(db.calls.map((call) => call.name)).toEqual(BOOT_ORDER);
  });

  it("a boot answer of list_my_companies is not read again when a screen mounts, for a user with a company or none (FLOW-1367)", async () => {
    for (const role of ["owner", null]) {
      db.role = role;
      db.calls = [];
      const queryClient = client();
      startHomeReads(queryClient, { pathname: "/", search: "" });
      await waitFor(() => {
        expect(db.calls).toHaveLength(BOOT_ORDER.length);
      });
      await settled(queryClient);
      // A client default of 0 makes every mount stale, as the app's does not: the read's own staleTime decides.
      queryClient.setDefaultOptions({ queries: { retry: false, staleTime: 0 } });
      const wrapper = ({ children }: { children: ReactNode }) => (
        <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
      );
      const { result, unmount } = renderHook(() => useMyCompaniesQuery(), { wrapper });
      await waitFor(() => {
        expect(result.current.data?.role).toBe(role);
      });
      await settled(queryClient);
      expect(db.calls.filter((call) => call.name === "list_my_companies")).toHaveLength(1);
      unmount();
    }
  });

  it("an answer with no company is read again once a few seconds have passed (an invite accepted elsewhere shows up)", async () => {
    db.role = null;
    const queryClient = client();
    const { result } = renderHook(() => useMyCompaniesQuery(), { wrapper: ({ children }: { children: ReactNode }) => <QueryClientProvider client={queryClient}>{children}</QueryClientProvider> });
    await waitFor(() => {
      expect(result.current.data?.companies).toEqual([]);
    });
    const later = Date.now() + 6_000;
    vi.useFakeTimers({ toFake: ["Date"], now: later });
    try {
      const again = renderHook(() => useMyCompaniesQuery(), { wrapper: ({ children }: { children: ReactNode }) => <QueryClientProvider client={queryClient}>{children}</QueryClientProvider> });
      await waitFor(() => {
        expect(db.calls.filter((call) => call.name === "list_my_companies")).toHaveLength(2);
      });
      again.unmount();
    } finally {
      vi.useRealTimers();
    }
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
