import { QueryClient, useQuery } from "@tanstack/react-query";
import { act } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { useRecurringScheduleQuery } from "./recurring-schedule";
import { renderWithProviders } from "./test-render";
import { dashboardQueryOptions } from "./use-books";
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

function Home() {
  useQuery(dashboardQueryOptions("off", PERIOD));
  useQuery(cashMonthsQueryOptions("off", 4));
  useRecurringScheduleQuery();
  return null;
}

describe("a read shared with the next screen survives the tab change (FLOW-1352)", () => {
  it("sends get_dashboard, cash_months and recurring_schedule once when one screen leaves and the next mounts in one commit", async () => {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const view = renderWithProviders(<Home key="home" />, { client });
    await vi.waitFor(() => { expect(sent.calls).toHaveLength(3); });
    await act(async () => { view.rerender(<Home key="next" />); await Promise.resolve(); });
    await act(async () => { await Promise.resolve(); });
    expect([...sent.calls].sort()).toEqual(["cash_months", "get_dashboard", "recurring_schedule"]);
  });
});
