import { type QueryKey, QueryClient, QueryClientProvider, useQuery } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ToastProvider } from "./toast";
import { useNotRelevant } from "./not-relevant";

const server = vi.hoisted(() => ({ marks: [] as string[], writes: 0 }));

vi.mock("../lib/supabase", () => ({
  getSupabase: () => ({
    rpc: (name: string, args: { p_kind: string; p_marked: boolean }) => {
      if (name !== "set_project_not_relevant") return Promise.resolve({ data: null, error: new Error(name) });
      server.writes += 1;
      server.marks = args.p_marked ? [...new Set([...server.marks, args.p_kind])] : server.marks.filter((kind) => kind !== args.p_kind);
      return Promise.resolve({ data: { kind: args.p_kind, marked: args.p_marked, not_relevant: server.marks }, error: null });
    },
  }),
}));

// FLOW-1428: the mark changes no figure. Its answer updates the project reads in place, and no other read is sent again or marked stale.

const PROJECT = ["project", "off", "p1", null, null] as const;
const OTHER_PERIOD = ["project", "off", "p1", "2026-01-01", "2026-12-31"] as const;
const RETURNS = ["project", "off", "p1", "returns"] as const;
const OTHER_PROJECT = ["project", "off", "p2", null, null] as const;
const HOME: QueryKey = ["dashboard", "off", { from: null, to: null }];
const PROJECTS: QueryKey = ["home", "off", "projects"];

let fetches: Map<string, number>;
const countOf = (key: QueryKey) => fetches.get(JSON.stringify(key)) ?? 0;
const detail = (marks: string[]) => ({ id: "p1", name: "פרויקט", not_relevant: marks });

/** A query that is active while mounted, and counts every request it makes. */
function Watch({ queryKey }: { queryKey: QueryKey }) {
  useQuery({
    queryKey,
    queryFn: () => {
      fetches.set(JSON.stringify(queryKey), countOf(queryKey) + 1);
      return Promise.resolve(detail(server.marks));
    },
  });
  return null;
}

function Page() {
  const marks = useNotRelevant("p1", [], false);
  return (
    <>
      <output data-testid="marked">{[...marks.marked].join(",")}</output>
      <button type="button" onClick={() => { marks.mark("arv"); }}>סימון</button>
      <button type="button" onClick={() => { marks.unmark("arv"); }}>ביטול סימון</button>
    </>
  );
}

function setup() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: 30 * 60_000 }, mutations: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <MemoryRouter>
        <ToastProvider>
          <Page />
          <Watch queryKey={PROJECT} />
          <Watch queryKey={RETURNS} />
          <Watch queryKey={HOME} />
        </ToastProvider>
      </MemoryRouter>
    </QueryClientProvider>,
  );
  return client;
}

async function settled(client: QueryClient) {
  await waitFor(() => { for (const key of [PROJECT, RETURNS, HOME]) expect(countOf(key)).toBe(1); });
  // Cached and not watched: another period of the project, another project, a list.
  client.setQueryData(OTHER_PERIOD, detail([]));
  client.setQueryData(OTHER_PROJECT, { ...detail([]), id: "p2" });
  client.setQueryData(PROJECTS, [{ id: "p1" }]);
}

const notMarkedStale = (client: QueryClient, key: QueryKey) => client.getQueryState(key)?.isInvalidated === false;

describe("the לא רלוונטי write's reads (FLOW-1428)", () => {
  beforeEach(() => {
    fetches = new Map();
    server.marks = [];
    server.writes = 0;
  });
  afterEach(() => { vi.restoreAllMocks(); });

  it("sends no read after a mark, shows it in every period's project read, and leaves the rest of the cache fresh", async () => {
    const client = setup();
    await settled(client);
    fireEvent.click(screen.getByRole("button", { name: "סימון" }));
    await waitFor(() => { expect(server.writes).toBe(1); });
    await waitFor(() => { expect(client.getQueryData<{ not_relevant: string[] }>(PROJECT)?.not_relevant).toEqual(["arv"]); });
    await new Promise((resolve) => { setTimeout(resolve, 30); });
    expect(client.getQueryData<{ not_relevant: string[] }>(OTHER_PERIOD)?.not_relevant).toEqual(["arv"]);
    // Nothing is read again: not the project, its returns, nor Home.
    for (const key of [PROJECT, RETURNS, HOME]) expect(countOf(key)).toBe(1);
    // Another project, and every read that does not show the mark, are untouched and not marked stale.
    expect(client.getQueryData<{ not_relevant: string[] }>(OTHER_PROJECT)?.not_relevant).toEqual([]);
    for (const key of [OTHER_PROJECT, PROJECTS, HOME, RETURNS]) expect(notMarkedStale(client, key)).toBe(true);
  });

  it("takes the mark back the same way: ביטול updates the reads and sends none", async () => {
    const client = setup();
    await settled(client);
    fireEvent.click(screen.getByRole("button", { name: "סימון" }));
    await waitFor(() => { expect(client.getQueryData<{ not_relevant: string[] }>(PROJECT)?.not_relevant).toEqual(["arv"]); });
    fireEvent.click(screen.getByRole("button", { name: "ביטול סימון" }));
    await waitFor(() => { expect(server.writes).toBe(2); });
    await waitFor(() => { expect(client.getQueryData<{ not_relevant: string[] }>(PROJECT)?.not_relevant).toEqual([]); });
    expect(client.getQueryData<{ not_relevant: string[] }>(OTHER_PERIOD)?.not_relevant).toEqual([]);
    for (const key of [PROJECT, RETURNS, HOME]) expect(countOf(key)).toBe(1);
    expect(notMarkedStale(client, PROJECTS)).toBe(true);
    expect(screen.getByTestId("marked")).toHaveTextContent("");
  });
});
