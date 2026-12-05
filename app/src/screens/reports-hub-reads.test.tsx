import { fireEvent, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { REPORTS_BALANCE, REPORTS_BY_PROJECT, REPORTS_STATEMENT } from "../dev/reports-sample";
import { renderWithProviders } from "../test-render";
import { ReportsHubScreen } from "./reports-hub-screen";

type Call = { name: string; args: unknown };
const rpc = vi.hoisted(() => ({ calls: [] as Call[] }));

vi.mock("../lib/supabase", () => ({
  getSupabase: () => ({
    rpc: (name: string, args?: unknown) => {
      rpc.calls.push({ name, args });
      return Promise.resolve(answer(name, args));
    },
  }),
}));

/** The server's JSON: bigints as digit strings. */
const json = (value: unknown): unknown => JSON.parse(JSON.stringify(value, (_key, item: unknown) => (typeof item === "bigint" ? item.toString() : item))) as unknown;

function answer(name: string, args: unknown): { data: unknown; error: null | { message: string } } {
  if (name === "get_pnl_statement") {
    const byProject = (args as { p_by_project?: boolean } | undefined)?.p_by_project === true;
    return { data: json(byProject ? REPORTS_BY_PROJECT : REPORTS_STATEMENT), error: null };
  }
  if (name === "mcp_balance_sheet") return { data: json(REPORTS_BALANCE), error: null };
  return { data: null, error: { message: "not served here" } };
}

afterEach(() => { rpc.calls = []; });

const statements = (byProject: boolean) => rpc.calls.filter((call) => call.name === "get_pnl_statement" && (call.args as { p_by_project: boolean }).p_by_project === byProject);

/** FLOW-1428: the hub's by-project P&L is the share sheet's project list only, so it is sent when the sheet opens. */
describe("the Reports hub's reads (FLOW-1428)", () => {
  it("opens without the by-project P&L and sends it when the share sheet opens", async () => {
    renderWithProviders(<ReportsHubScreen />, { route: "/reports" });
    const share = await screen.findByRole("button", { name: "שליחת רווח והפסד ומאזן לרו״ח" });
    await waitFor(() => { expect(rpc.calls.some((call) => call.name === "mcp_balance_sheet")).toBe(true); });
    expect(statements(false)).toHaveLength(1);
    expect(statements(true)).toHaveLength(0);
    fireEvent.click(share);
    await waitFor(() => { expect(statements(true)).toHaveLength(1); });
  });

  it("does not send it again for the plain P&L's refetch when the sheet stays closed", async () => {
    const { client } = renderWithProviders(<ReportsHubScreen />, { route: "/reports" });
    await screen.findByRole("button", { name: "שליחת רווח והפסד ומאזן לרו״ח" });
    await client.invalidateQueries({ queryKey: ["dashboard"] });
    await waitFor(() => { expect(statements(false).length).toBeGreaterThan(1); });
    expect(statements(true)).toHaveLength(0);
  });
});
