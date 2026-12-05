import { type QueryKey, type QueryClient, QueryClientProvider, useQuery } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createQueryClient } from "../query-client";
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

// FLOW-1428: the mark changes no figure. Its answer updates the project reads in place, so no project or returns read is sent. These tests use the
// app's own query client (query-client.ts), whose mutation cache marks every cached read stale after any write, as it does for every other write.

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
  const client = createQueryClient();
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

const markedStale = (client: QueryClient, key: QueryKey) => client.getQueryState(key)?.isInvalidated === true;

describe("the לא רלוונטי write's reads (FLOW-1428)", () => {
  beforeEach(() => {
    fetches = new Map();
    server.marks = [];
    server.writes = 0;
  });
  afterEach(() => { vi.restoreAllMocks(); });

  it("sends no project, returns or Home read after a mark, shows it in every period's project read, and the cache is marked stale as for any write", async () => {
    const client = setup();
    await settled(client);
    fireEvent.click(screen.getByRole("button", { name: "סימון" }));
    await waitFor(() => { expect(server.writes).toBe(1); });
    await waitFor(() => { expect(client.getQueryData<{ not_relevant: string[] }>(PROJECT)?.not_relevant).toEqual(["arv"]); });
    await new Promise((resolve) => { setTimeout(resolve, 30); });
    expect(client.getQueryData<{ not_relevant: string[] }>(OTHER_PERIOD)?.not_relevant).toEqual(["arv"]);
    // Nothing is read again: not the project, its returns, nor Home.
    for (const key of [PROJECT, RETURNS, HOME]) expect(countOf(key)).toBe(1);
    // Another project's marks are untouched. Every cached read is marked stale (not read), the app's rule after any write.
    expect(client.getQueryData<{ not_relevant: string[] }>(OTHER_PROJECT)?.not_relevant).toEqual([]);
    for (const key of [OTHER_PROJECT, PROJECTS, HOME, RETURNS]) expect(markedStale(client, key)).toBe(true);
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
    expect(markedStale(client, PROJECTS)).toBe(true);
    expect(screen.getByTestId("marked")).toHaveTextContent("");
  });
});

/** A get_project read whose answer the test holds: the first request (the refetch behind kept figures) waits for `release`. */
function InFlightPage({ held }: { held: { release: () => void; calls: number } }) {
  const query = useQuery({
    queryKey: PROJECT,
    queryFn: async () => {
      held.calls += 1;
      if (held.calls === 1) {
        await new Promise<void>((resolve) => { held.release = resolve; });
        return { figure: "old", not_relevant: [] as string[] };
      }
      return { figure: "new", not_relevant: [...server.marks] };
    },
  });
  const marks = useNotRelevant("p1", query.data?.not_relevant, false);
  return (
    <>
      <output data-testid="figure">{query.data?.figure}</output>
      <output data-testid="marks">{query.data?.not_relevant.join(",")}</output>
      <output data-testid="shown">{[...marks.marked].join(",")}</output>
      <button type="button" onClick={() => { marks.mark("arv"); }}>סימון</button>
    </>
  );
}

describe("a mark tapped while the project read is in flight (FLOW-1428)", () => {
  beforeEach(() => {
    fetches = new Map();
    server.marks = [];
    server.writes = 0;
  });

  it("ends on the new figures with the new mark: the read in flight is not cancelled into the old figures", async () => {
    const client = createQueryClient();
    // Kept figures, older than the freshness window: the page shows them while it reads again (decision 0271).
    client.setQueryData(PROJECT, { figure: "kept", not_relevant: [] }, { updatedAt: Date.now() - 31 * 60_000 });
    const held = { release: () => undefined, calls: 0 };
    render(
      <QueryClientProvider client={client}>
        <MemoryRouter>
          <ToastProvider>
            <InFlightPage held={held} />
          </ToastProvider>
        </MemoryRouter>
      </QueryClientProvider>,
    );
    await waitFor(() => { expect(held.calls).toBe(1); });
    expect(screen.getByTestId("figure")).toHaveTextContent("kept");
    fireEvent.click(screen.getByRole("button", { name: "סימון" }));
    await waitFor(() => { expect(server.writes).toBe(1); });
    // The read in flight is read again after the write; the first one answers late, with the old figures.
    await waitFor(() => { expect(held.calls).toBe(2); });
    held.release();
    await waitFor(() => { expect(screen.getByTestId("figure")).toHaveTextContent("new"); });
    expect(screen.getByTestId("marks")).toHaveTextContent("arv");
    expect(screen.getByTestId("shown")).toHaveTextContent("arv");
    await new Promise((resolve) => { setTimeout(resolve, 30); });
    expect(screen.getByTestId("figure")).toHaveTextContent("new");
    expect(client.getQueryState(PROJECT)?.fetchStatus).toBe("idle");
    expect(held.calls).toBe(2);
  });
});
