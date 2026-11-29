import { QueryClient, useQuery } from "@tanstack/react-query";
import { act } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { useMissingBillsQuery, useRecurringChangesQuery } from "./forecast";
import { projectsCashMonthOptions } from "./project-cash";
import { useRecurringScheduleQuery } from "./recurring-schedule";
import { TeamApiProvider, type TeamApi } from "./team-api";
import { useMyCompaniesQuery } from "./team-queries";
import { renderWithProviders } from "./test-render";
import { categoriesQueryOptions, dashboardQueryOptions, projectQueryOptions, useSumitStatusQuery } from "./use-books";
import { cashMonthsQueryOptions } from "./use-cash";

// FLOW-1352: a read two screens share is not cancelled when the first screen goes in the commit that mounts the second. FLOW-1348 passed
// React Query's signal to these reads, and a query that has used its signal is cancelled (and its request aborted) when the last observer
// leaves, so the next screen sent the same read again on every tab change. Invented names only.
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
  return null;
}

const SHARED = [
  "cash_months", "get_dashboard", "get_project", "list_categories", "missing_bills", "projects_cash_month", "recurring_changes", "recurring_schedule", "sumit_status",
];

describe("a read shared with the next screen survives the tab change (FLOW-1352)", () => {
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
