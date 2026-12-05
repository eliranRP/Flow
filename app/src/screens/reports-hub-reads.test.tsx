import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { REPORTS_BALANCE, REPORTS_BY_PROJECT, REPORTS_STATEMENT } from "../dev/reports-sample";
import { createQueryClient } from "../query-client";
import { renderWithProviders } from "../test-render";
import { ReportsHubScreen } from "./reports-hub-screen";

type Call = { name: string; args: unknown };
/** `held`: reads the test keeps waiting until it releases them; `byProjectFails`: the by-project P&L answers with an error. */
const rpc = vi.hoisted(() => ({ calls: [] as Call[], held: new Map<string, Promise<void>>(), byProjectFails: false }));

vi.mock("../lib/supabase", () => ({
  getSupabase: () => ({
    rpc: async (name: string, args?: unknown) => {
      rpc.calls.push({ name, args });
      const key = name === "get_pnl_statement" && (args as { p_by_project?: boolean } | undefined)?.p_by_project === true ? "by-project" : name;
      await rpc.held.get(key);
      return answer(name, args);
    },
  }),
}));

/** The server's JSON: bigints as digit strings. */
const json = (value: unknown): unknown => JSON.parse(JSON.stringify(value, (_key, item: unknown) => (typeof item === "bigint" ? item.toString() : item))) as unknown;

function answer(name: string, args: unknown): { data: unknown; error: null | { message: string } } {
  if (name === "get_pnl_statement") {
    const byProject = (args as { p_by_project?: boolean } | undefined)?.p_by_project === true;
    if (byProject && rpc.byProjectFails) return { data: null, error: { message: "boom" } };
    return { data: json(byProject ? REPORTS_BY_PROJECT : REPORTS_STATEMENT), error: null };
  }
  if (name === "mcp_balance_sheet") return { data: json(REPORTS_BALANCE), error: null };
  return { data: null, error: { message: "not served here" } };
}

/** Holds a read until the returned function is called. */
function hold(key: string): () => void {
  let release: () => void = () => undefined;
  rpc.held.set(key, new Promise<void>((resolve) => { release = resolve; }));
  return release;
}

afterEach(() => {
  rpc.calls = [];
  rpc.held = new Map();
  rpc.byProjectFails = false;
});

const statements = (byProject: boolean) => rpc.calls.filter((call) => call.name === "get_pnl_statement" && (call.args as { p_by_project: boolean }).p_by_project === byProject);
/** The app's query client (query-client.ts); the member report is not served here, so its failure is not retried (it answers at once, not after a second). */
function liveClient() {
  const client = createQueryClient();
  client.setQueryDefaults(["member-report"], { retry: false });
  return client;
}
const SHARE ="שליחת רווח והפסד ומאזן לרו״ח";
const sleep = (ms: number) => new Promise((resolve) => { setTimeout(resolve, ms); });

/**
 * FLOW-1428 (owner, 2026-12-05: "Load it after the cards"): the hub's by-project P&L feeds the share sheet's project list and the
 * "לפי פרויקט" page, not the first view, so it starts once the hub's own reads (P&L, balance, member report) have answered.
 * These tests run on the app's own query client (query-client.ts).
 */
describe("the Reports hub's by-project read (FLOW-1428)", () => {
  it("is not sent while a card's read is out, and is sent once when the cards have their data", async () => {
    const releaseBalance = hold("mcp_balance_sheet");
    renderWithProviders(<ReportsHubScreen />, { route: "/reports", client: liveClient() });
    await screen.findByRole("button", { name: SHARE });
    await waitFor(() => { expect(rpc.calls.some((call) => call.name === "get_member_report")).toBe(true); });
    await sleep(50);
    expect(statements(false)).toHaveLength(1);
    expect(rpc.calls.some((call) => call.name === "mcp_balance_sheet")).toBe(true);
    expect(statements(true)).toHaveLength(0);
    releaseBalance();
    await waitFor(() => { expect(statements(true)).toHaveLength(1); });
    await sleep(50);
    expect(statements(true)).toHaveLength(1);
  });

  it("waits for a card's refresh too, when the cards already draw from cached or kept data", async () => {
    const client = liveClient();
    const first = renderWithProviders(<ReportsHubScreen />, { route: "/reports", client });
    await waitFor(() => { expect(statements(true)).toHaveLength(1); });
    first.unmount();
    // Back on the hub: the cards have data but it is stale, and the by-project read is not cached.
    client.removeQueries({ queryKey: ["dashboard", "pnl-statement"], predicate: (query) => query.queryKey[6] === true });
    await client.invalidateQueries({ refetchType: "none" });
    rpc.calls = [];
    const releaseBalance = hold("mcp_balance_sheet");
    renderWithProviders(<ReportsHubScreen />, { route: "/reports", client });
    await screen.findByRole("button", { name: SHARE });
    await waitFor(() => { expect(rpc.calls.some((call) => call.name === "mcp_balance_sheet")).toBe(true); });
    await sleep(50);
    expect(statements(true)).toHaveLength(0);
    releaseBalance();
    await waitFor(() => { expect(statements(true)).toHaveLength(1); });
  });

  it("is sent at once when the share sheet opens before the cards have answered", async () => {
    hold("mcp_balance_sheet");
    renderWithProviders(<ReportsHubScreen />, { route: "/reports", client: liveClient() });
    fireEvent.click(await screen.findByRole("button", { name: SHARE }));
    await waitFor(() => { expect(statements(true)).toHaveLength(1); });
  });

  it("is refetched with the other dashboard reads once started, as before", async () => {
    const { client } = renderWithProviders(<ReportsHubScreen />, { route: "/reports", client: liveClient() });
    await waitFor(() => { expect(statements(true)).toHaveLength(1); });
    await client.invalidateQueries({ queryKey: ["dashboard"] });
    await waitFor(() => { expect(statements(false)).toHaveLength(2); });
    await waitFor(() => { expect(statements(true)).toHaveLength(2); });
  });

  it("waits for the member report too: the cards' P&L and balance are in, the member report is out", async () => {
    const releaseMember = hold("get_member_report");
    renderWithProviders(<ReportsHubScreen />, { route: "/reports", client: liveClient() });
    await screen.findByRole("button", { name: SHARE });
    await waitFor(() => { expect(rpc.calls.some((call) => call.name === "get_member_report")).toBe(true); });
    await waitFor(() => { expect(rpc.calls.some((call) => call.name === "mcp_balance_sheet")).toBe(true); });
    await sleep(50);
    expect(statements(false)).toHaveLength(1);
    expect(statements(true)).toHaveLength(0);
    releaseMember();
    await waitFor(() => { expect(statements(true)).toHaveLength(1); });
  });

  it("once started for a period it stays on while a card refetches by itself (the latch), so a by-project refresh in that time is sent", async () => {
    const { client } = renderWithProviders(<ReportsHubScreen />, { route: "/reports", client: liveClient() });
    await waitFor(() => { expect(statements(true)).toHaveLength(1); });
    const balanceReads = () => rpc.calls.filter((call) => call.name === "mcp_balance_sheet").length;
    await sleep(50);
    const releaseBalance = hold("mcp_balance_sheet");
    const before = balanceReads();
    // Only the balance card refetches (no invalidation covers the by-project key); it is out, so the cards are not settled.
    void client.refetchQueries({ queryKey: ["balance-sheet"] });
    await waitFor(() => { expect(balanceReads()).toBe(before + 1); });
    await sleep(50);
    expect(statements(true)).toHaveLength(1);
    // A refresh of the by-project read while the card is out: it is still on, so it is read again.
    void client.invalidateQueries({ queryKey: ["dashboard", "pnl-statement"], predicate: (query) => query.queryKey[6] === true });
    await waitFor(() => { expect(statements(true)).toHaveLength(2); });
    releaseBalance();
  });

  it("a dashboard refetch before it started does not send it", async () => {
    const releaseBalance = hold("mcp_balance_sheet");
    const { client } = renderWithProviders(<ReportsHubScreen />, { route: "/reports", client: liveClient() });
    await screen.findByRole("button", { name: SHARE });
    await client.invalidateQueries({ queryKey: ["dashboard"] });
    await sleep(50);
    expect(statements(true)).toHaveLength(0);
    releaseBalance();
    await waitFor(() => { expect(statements(true).length).toBeGreaterThan(0); });
  });

  it("starts when a card's read failed, and a failed by-project read shows the retry line under פירוקים", async () => {
    rpc.byProjectFails = true;
    renderWithProviders(<ReportsHubScreen />, { route: "/reports", client: liveClient() });
    await waitFor(() => { expect(statements(true).length).toBeGreaterThan(0); });
    expect(await screen.findByRole("button", { name: "נסו שוב" })).toBeInTheDocument();
  });

  it("the share sheet opens without the project toggle while the read loads, then shows it, and sharing does not wait", async () => {
    const releaseByProject = hold("by-project");
    renderWithProviders(<ReportsHubScreen />, { route: "/reports", client: liveClient() });
    fireEvent.click(await screen.findByRole("button", { name: SHARE }));
    const sheet = await screen.findByRole("dialog");
    await waitFor(() => { expect(statements(true)).toHaveLength(1); });
    expect(within(sheet).queryByText("כל הפרויקטים")).toBeNull();
    expect(within(sheet).getByRole("button", { name: "שיתוף PDF" })).toBeEnabled();
    releaseByProject();
    expect(await within(sheet).findByText("כל הפרויקטים")).toBeInTheDocument();
  });
});
