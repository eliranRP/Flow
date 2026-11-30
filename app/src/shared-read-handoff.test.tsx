import { QueryClient, useQuery } from "@tanstack/react-query";
import { act } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { useCompanyCurrencyQuery } from "./company-currency";
import { overridesQuery } from "./forecast-overrides-query";
import { useMissingBillsQuery, useProjectRecurringChangesQuery, useRecurringChangesQuery } from "./forecast";
import { useJevBookingCountQuery } from "./jev-booking-count";
import { useMonthForecastQuery } from "./month-forecast-query";
import { useProjectForecast } from "./project-forecast-query";
import { projectsCashMonthOptions, useProjectCashMonthLinesQuery, useProjectCashMonthsQuery } from "./project-cash";
import { useRecurringScheduleQuery } from "./recurring-schedule";
import { TeamApiProvider, type TeamApi } from "./team-api";
import { useMyCompaniesQuery } from "./team-queries";
import { renderWithProviders } from "./test-render";
import { categoriesQueryOptions, dashboardQueryOptions, projectQueryOptions, useProfitMonthsQuery, useSumitStatusQuery, useUnpaidQuery } from "./use-books";
import { cashMonthsQueryOptions } from "./use-cash";

// FLOW-1352: a read two screens share is not cancelled when the first screen goes in the commit that mounts the second. FLOW-1348 passed
// React Query's signal to these reads, and a query that has used its signal is cancelled (and its request aborted) when the last observer
// leaves, so the next screen sent the same read again on every tab change. FLOW-1363 does the same for the rest of the shared reads below.
// Invented names only.
const sent = vi.hoisted(() => ({ calls: [] as string[] }));
vi.mock("./lib/supabase", () => ({
  getSupabase: () => ({
    // A request that never answers; an aborted one rejects, as the real client's does.
    rpc: (name: string) => {
      sent.calls.push(name);
      return {
        abortSignal: (signal: AbortSignal) => new Promise((_, reject) => { signal.addEventListener("abort", () => { reject(new Error("aborted")); }); }),
        then: () => undefined,
      };
    },
  }),
}));
vi.mock("./wait-for-session", () => ({ waitForAccessToken: () => Promise.resolve() }));

const PERIOD = { from: null, to: null } as never;

// list_my_companies is not an rpc of the mocked client here: a fake team API counts its sends.
const companies = vi.hoisted(() => ({ calls: 0 }));
const fakeTeamApi = { ready: () => true, sampleUser: "sample-user", listMyCompanies: () => { companies.calls += 1; return new Promise(() => undefined); } } as unknown as TeamApi;

function Home() {
  useQuery(dashboardQueryOptions("off", PERIOD));
  useQuery(cashMonthsQueryOptions("off", 4));
  useRecurringScheduleQuery();
  useMissingBillsQuery();
  useRecurringChangesQuery();
  useQuery(categoriesQueryOptions("off"));
  useSumitStatusQuery();
  useQuery(projectQueryOptions("off", "project-1", null));
  useQuery(projectsCashMonthOptions("2026-11", "project-1"));
  useMyCompaniesQuery();
  // FLOW-1363: the rest of the shared reads.
  useCompanyCurrencyQuery();
  useQuery(overridesQuery("2026-11", "off", true));
  useJevBookingCountQuery();
  useUnpaidQuery();
  useProjectForecast("project-1", "2026-11", "2026-11-30", null, true);
  useProfitMonthsQuery("project-1", PERIOD);
  useProjectCashMonthsQuery("project-1");
  useProjectCashMonthLinesQuery("project-1", "2026-11", null);
  useProjectRecurringChangesQuery("project-1");
  useMonthForecastQuery("2026-11");
  return null;
}

// Sorted. project_cash_month_lines goes out twice: one request per side (counted and kept).
const SHARED = [
  "cash_months", "forecast_overrides_for", "get_dashboard", "get_profit_months", "get_project", "list_categories", "list_jev_bookings", "list_unpaid",
  "mcp_company_loan_currency", "missing_bills", "month_forecast", "project_cash_month_lines", "project_cash_month_lines", "project_cash_months",
  "project_forecast", "project_recurring_changes", "projects_cash_month", "recurring_changes", "recurring_schedule", "sumit_status",
];

describe("a read shared with the next screen survives the tab change (FLOW-1352, FLOW-1363)", () => {
  it("sends each shared read once when one screen leaves and the next mounts in one commit", async () => {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const view = renderWithProviders(<TeamApiProvider api={fakeTeamApi}><Home key="home" /></TeamApiProvider>, { client });
    await vi.waitFor(() => { expect(sent.calls).toHaveLength(SHARED.length); expect(companies.calls).toBe(1); });
    await act(async () => { view.rerender(<TeamApiProvider api={fakeTeamApi}><Home key="next" /></TeamApiProvider>); await Promise.resolve(); });
    await act(async () => { await Promise.resolve(); });
    expect([...sent.calls].sort()).toEqual(SHARED);
    expect(companies.calls).toBe(1);
  });
});
