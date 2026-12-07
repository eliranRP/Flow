import { hashKey, QueryClient } from "@tanstack/react-query";
import { act, screen, waitFor } from "@testing-library/react";
import { Route, Routes } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { KEPT_VERSION, resetKeptReadsForTests } from "../kept-reads";
import type { KeptRow, KeptStore } from "../kept-store";
import { resetShownCompanyForTests, setShownCompany } from "../lib/company-header";
import { shiftMonthKey } from "../period";
import { renderWithProviders } from "../test-render";
import { israelToday } from "../ui/date-math";
import { HomeScreen } from "./HomeScreen";

/**
 * FLOW-1401: Home draws a kept `unpaid` answer for a company whose kept get_dashboard answer (any period) says it has open imported invoices,
 * before this period's dashboard answer is in (as before FLOW-1392), and drops the row when the fresh answer says the flag is off.
 */
const USER = "u-1";
const COMPANY = "11111111-1111-4111-8111-111111111111";
const OTHER_COMPANY = "22222222-2222-4222-8222-222222222222";

const rpc = vi.hoisted(() => ({
  calls: [] as string[],
  /** get_dashboard's answer, once released (a held read never answers on its own). */
  dashboard: { release: (_data: unknown): void => undefined, answer: null as Promise<unknown> | null },
}));

vi.mock("../lib/supabase", () => ({
  getSupabase: () => ({
    rpc: (name: string) => {
      rpc.calls.push(name);
      const answer = name === "get_dashboard" ? rpc.dashboard.answer ?? new Promise(() => undefined)
        : name === "list_unpaid" ? new Promise(() => undefined)
        : name === "cash_months" ? Promise.resolve(CASH)
        : ["missing_bills", "list_missing_bills", "recurring_schedule", "list_jev_bookings", "recurring_changes"].includes(name) ? Promise.resolve([])
        : name === "count_transfer_matches" ? Promise.resolve(0)
        : Promise.resolve(null);
      return Object.assign(answer.then((data) => ({ data, error: null })), { setHeader: () => answer });
    },
  }),
}));

const current = israelToday().slice(0, 7);
const month = (back: number) => shiftMonthKey(current, -back);
const row = (inMinor: number, outMinor: number) => ({
  currency: "ILS", in_minor: inMinor, out_minor: outMinor, net_minor: inMinor - outMinor, profit_minor: inMinor - outMinor,
  excluded_count: 0, excluded_in_minor: 0, excluded_out_minor: 0, not_in_profit_categories: [],
});
const CASH = {
  basis: "paid",
  base_currency: "ILS",
  months: [0, 1, 2, 3].map((back) => ({ month: `${month(back)}-01`, by_currency: [row(1_800_000, 1_480_000)] })),
};
const DASHBOARD = {
  company_id: "co", name: "חברה לדוגמה", vat_registered: true, basis: "invoiced", from: `${current}-01`, to: israelToday(),
  income_agorot: 1_000_000, direct_agorot: 400_000, shared_agorot: 0, overhead_agorot: 0, expense_agorot: 400_000, net_profit_agorot: 600_000,
  prev_income_agorot: null, prev_expense_agorot: null, prev_net_agorot: null, active_projects: 1, review_count: 0, projects: [], by_currency: [],
};

const invoice = { id: "a", description: "Invoice a", doc_date: "2026-10-01", project_name: null, customer_name: "Example Client", open_gross_agorot: 2_340_000n, open_net_agorot: 2_340_000n, currency: "ILS", direction: "income" };
const UNPAID_ROW = /^חשבונית פתוחה אחת · ₪23,400/;

/** A kept dashboard answer of an earlier day's period: not the key Home reads now. */
const KEPT_DASHBOARD_KEY = ["dashboard", "off", { kind: "months3", from: "2000-01-01", to: "2000-03-31" }] as const;
const keptDashboard = (data: unknown): KeptRow => ({ id: hashKey(KEPT_DASHBOARD_KEY), owner: `${USER}|${COMPANY}`, version: KEPT_VERSION, at: Date.now(), size: 10, key: JSON.stringify(KEPT_DASHBOARD_KEY), data });

function memoryStore(rows: KeptRow[]): KeptStore {
  const held = new Map(rows.map((item) => [item.id, item]));
  return {
    all: () => Promise.resolve([...held.values()]),
    ids: () => Promise.resolve([...held.keys()]),
    get: (ids) => Promise.resolve(ids.flatMap((id) => held.get(id) ?? [])),
    put: () => Promise.resolve(),
    remove: () => Promise.resolve(),
    clear: () => Promise.resolve(),
  };
}

function open(kept: KeptRow[]) {
  resetKeptReadsForTests(memoryStore(kept));
  // The put-back has restored the kept unpaid list into the cache (stale, as it comes back).
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  client.setQueryData(["unpaid", "off"], [invoice]);
  return renderWithProviders(<Routes><Route path="/" element={<HomeScreen />} /></Routes>, { route: "/", client });
}

beforeEach(() => {
  rpc.calls = [];
  rpc.dashboard.answer = new Promise((resolve) => { rpc.dashboard.release = (data) => { resolve(data); }; });
  resetShownCompanyForTests();
  setShownCompany(USER, COMPANY);
});

describe("Home's kept unpaid row (FLOW-1401)", () => {
  it("draws the kept unpaid answer at once for a company whose kept dashboard says it has open imported invoices, before get_dashboard answers", async () => {
    open([keptDashboard({ ...DASHBOARD, has_open_imported_invoices: true })]);
    expect(await screen.findByRole("link", { name: UNPAID_ROW })).toHaveAttribute("href", "/unpaid");
    expect(rpc.calls).toContain("get_dashboard");
  });

  it("drops the row as soon as the fresh get_dashboard says the flag is off, and it does not come back", async () => {
    open([keptDashboard({ ...DASHBOARD, has_open_imported_invoices: true })]);
    await screen.findByRole("link", { name: UNPAID_ROW });
    await act(async () => { rpc.dashboard.release(DASHBOARD); await Promise.resolve(); });
    await waitFor(() => { expect(screen.queryByRole("link", { name: /חשבונית פתוחה/ })).toBeNull(); });
    // The fresh answer decides from then on: the row does not come back.
    await new Promise((resolve) => { setTimeout(resolve, 30); });
    expect(screen.queryByRole("link", { name: /חשבונית פתוחה/ })).toBeNull();
  });

  it("keeps the row when the fresh get_dashboard still says the flag is on", async () => {
    open([keptDashboard({ ...DASHBOARD, has_open_imported_invoices: true })]);
    await screen.findByRole("link", { name: UNPAID_ROW });
    await act(async () => { rpc.dashboard.release({ ...DASHBOARD, has_open_imported_invoices: true }); await Promise.resolve(); });
    await new Promise((resolve) => { setTimeout(resolve, 30); });
    expect(screen.getByRole("link", { name: UNPAID_ROW })).toBeInTheDocument();
  });

  it("after a switch to a company with nothing kept, the first company's kept flag is no hint: an unpaid answer is not drawn on it", async () => {
    const view = open([keptDashboard({ ...DASHBOARD, has_open_imported_invoices: true })]);
    await screen.findByRole("link", { name: UNPAID_ROW });
    // As team-queries.ts switches: the shown company changes, then every query resets (Home is not remounted).
    await act(async () => { setShownCompany(USER, OTHER_COMPANY); void view.client.resetQueries(); await Promise.resolve(); });
    // An unpaid answer lands for the new company before its dashboard answers: Home draws it only on a flag of that company.
    await act(async () => { view.client.setQueryData(["unpaid", "off"], [invoice]); await new Promise((resolve) => { setTimeout(resolve, 60); }); });
    expect(screen.queryByRole("link", { name: /חשבונית פתוחה/ })).toBeNull();
  });

  it("after a switch, the first company's kept flag sends no list_unpaid for the new company while its own kept look-up is in flight", async () => {
    const view = open([keptDashboard({ ...DASHBOARD, has_open_imported_invoices: true })]);
    await screen.findByRole("link", { name: UNPAID_ROW });
    // The fresh answer says the flag is off: the unpaid read is off, and the hook keeps the first company's kept flag (true).
    await act(async () => { rpc.dashboard.release(DASHBOARD); await Promise.resolve(); });
    await waitFor(() => { expect(screen.queryByRole("link", { name: /חשבונית פתוחה/ })).toBeNull(); });
    // The new company's get_dashboard does not answer (a round trip on a phone): the window where only a kept flag can drive the unpaid read.
    rpc.dashboard.answer = null;
    const before = rpc.calls.filter((name) => name === "list_unpaid").length;
    await act(async () => { setShownCompany(USER, OTHER_COMPANY); void view.client.resetQueries(); await new Promise((resolve) => { setTimeout(resolve, 60); }); });
    expect(rpc.calls.filter((name) => name === "list_unpaid")).toHaveLength(before);
  });

  it("draws no kept unpaid answer when no kept dashboard answer says the company has the invoices (a kept one without the flag, or none)", async () => {
    for (const kept of [[], [keptDashboard(DASHBOARD)]]) {
      const view = open(kept);
      await screen.findByText("תזרים · עד היום");
      await new Promise((resolve) => { setTimeout(resolve, 40); });
      expect(screen.queryByRole("link", { name: /חשבונית פתוחה/ })).toBeNull();
      view.unmount();
    }
  });
});
