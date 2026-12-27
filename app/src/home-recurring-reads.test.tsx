import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { renderHook, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { homeRecurringQueryOptions, useHomeRecurringQueries } from "./home-recurring-reads";

// --- home-recurring-reads.test.tsx (FLOW-1442)

const db = vi.hoisted(() => ({
  calls: [] as string[],
  failBoth: false,
  changes: [{ transaction_id: "t-big" }] as unknown[],
  amount: [{ transaction_id: "t-big" }, { transaction_id: "t-small" }] as unknown[],
}));

vi.mock("./lib/supabase", () => ({
  getSupabase: () => ({
    rpc: (name: string) => {
      db.calls.push(name);
      if (name === "recurring_changes_both") {
        return Promise.resolve(db.failBoth
          ? { data: null, error: new Error("not deployed") }
          : { data: { changes: db.changes, amount_changes: db.amount }, error: null });
      }
      return Promise.resolve({ data: name === "recurring_changes" ? db.changes : db.amount, error: null });
    },
  }),
}));
vi.mock("./wait-for-session", () => ({ waitForAccessToken: () => Promise.resolve() }));
vi.mock("./load-read-schemas", () => ({
  preloadReadSchemas: () => undefined,
  loadReadSchemas: () => Promise.resolve({
    recurringChangesSchema: { parse: (data: unknown): unknown[] => { if (!Array.isArray(data)) throw new Error("shape"); return data as unknown[]; } },
    recurringAmountChangesSchema: { parse: (data: unknown): unknown[] => { if (!Array.isArray(data)) throw new Error("shape"); return data as unknown[]; } },
  }),
}));

function client() {
  return new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: 60_000 } } });
}

beforeEach(() => {
  db.calls = [];
  db.failBoth = false;
});

describe("Home's two recurring lists, one read (FLOW-1442)", () => {
  it("fills both keys from one request, each with its own half", async () => {
    const queryClient = client();
    const options = homeRecurringQueryOptions("off");
    await Promise.all([queryClient.query(options.changes), queryClient.query(options.amountChanges)]);
    expect(db.calls).toEqual(["recurring_changes_both"]);
    expect(queryClient.getQueryData(["recurring-changes", "off"])).toEqual(db.changes);
    expect(queryClient.getQueryData(["recurring-amount-changes", "off"])).toEqual(db.amount);
  });

  it("sends one request when Home mounts with nothing started, and none again once it is in", async () => {
    const queryClient = client();
    const wrapper = ({ children }: { children: ReactNode }) => <QueryClientProvider client={queryClient}><MemoryRouter>{children}</MemoryRouter></QueryClientProvider>;
    const { result } = renderHook(() => useHomeRecurringQueries(), { wrapper });
    await waitFor(() => {
      expect(result.current.changes.data).toEqual(db.changes);
      expect(result.current.amountChanges.data).toEqual(db.amount);
    });
    expect(db.calls).toEqual(["recurring_changes_both"]);
  });

  it("an invalidation of both keys while Home is mounted is one request again", async () => {
    const queryClient = client();
    const wrapper = ({ children }: { children: ReactNode }) => <QueryClientProvider client={queryClient}><MemoryRouter>{children}</MemoryRouter></QueryClientProvider>;
    const { result } = renderHook(() => useHomeRecurringQueries(), { wrapper });
    await waitFor(() => { expect(result.current.amountChanges.data).toEqual(db.amount); });
    db.calls = [];
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ["recurring-changes"] }),
      queryClient.invalidateQueries({ queryKey: ["recurring-amount-changes"] }),
    ]);
    expect(db.calls).toEqual(["recurring_changes_both"]);
  });

  it("falls back to each key's own read when the one read fails, so Home shows what it did before", async () => {
    db.failBoth = true;
    const queryClient = client();
    const options = homeRecurringQueryOptions("off");
    await Promise.all([queryClient.query(options.changes), queryClient.query(options.amountChanges)]);
    expect(db.calls.sort()).toEqual(["recurring_amount_changes", "recurring_changes", "recurring_changes_both"]);
    expect(queryClient.getQueryData(["recurring-changes", "off"])).toEqual(db.changes);
    expect(queryClient.getQueryData(["recurring-amount-changes", "off"])).toEqual(db.amount);
  });
});
