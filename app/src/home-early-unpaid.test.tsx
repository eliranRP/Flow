import { QueryClient } from "@tanstack/react-query";
import { hashKey } from "@tanstack/react-query";
import { waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { startHomeReads } from "./home-early-reads";
import { KEPT_MAX_AGE_MS, KEPT_VERSION, resetKeptReadsForTests } from "./kept-reads";
import type { KeptRow, KeptStore } from "./kept-store";
import { PRIORITY_HEADER, withReadCap } from "./lib/read-cap";
import { resetShownCompanyForTests, setShownCompany } from "./lib/company-header";
import { defaultPeriod } from "./period";

/**
 * FLOW-1401: a company with open imported invoices gets `list_unpaid` as early as before FLOW-1392 (the boot's request order), and any other
 * company still sends none. Requests are counted at the Supabase client: `calls` in the order the boot asks, `sent` in the order the read cap
 * sends them (the cap is the real one, four slots, a priority lane).
 */
const USER = "u-1";
const COMPANY = "11111111-1111-4111-8111-111111111111";
const OWNER = `${USER}|${COMPANY}`;

const t = vi.hoisted(() => ({
  /** get_dashboard's answer (null: never answers). */
  dashboard: null as Record<string, unknown> | null,
  calls: [] as string[],
  /** Through the real read cap: the order the requests leave, and the held ones to release. */
  sent: [] as string[],
  /** The reads that asked for the priority lane (the cap strips the header before it sends). */
  marked: [] as string[],
  held: [] as Array<{ name: string; release: () => void }>,
  capped: false,
  cap: null as null | ((input: string, init: RequestInit) => Promise<Response>),
}));

vi.mock("./auth", () => ({ useAuth: () => ({ status: "authed", session: { user: { id: "u-1" } } }) }));
vi.mock("./wait-for-session", () => ({ waitForAccessToken: () => Promise.resolve() }));
vi.mock("./lib/supabase", () => ({
  getSupabase: () => ({
    auth: { getSession: () => Promise.resolve({ data: { session: { access_token: "t", user: { id: "u-1" } } } }) },
    rpc: (name: string) => {
      t.calls.push(name);
      const headers: Record<string, string> = {};
      const answerOf = (): unknown => name === "get_dashboard" ? t.dashboard
        : name === "list_my_companies" ? { active_id: "11111111-1111-4111-8111-111111111111", role: "owner", companies: [] }
        : name === "month_forecast" ? { month: "m", base: "ILS", build: { items: [], income: [], expense: [], moved: [], small: [], incomeTotal: 0, expenseTotal: 0, changed: 0 }, overrides: [] }
        : name === "cash_month_lines" ? { lines: [], has_more: false }
        : name === "count_transfer_matches" ? 0
        : name === "count_utility_refunds" ? { not_refunded_count: 0, not_refunded_by_currency: [] }
        : ["list_unpaid", "missing_bills", "recurring_changes", "list_jev_bookings", "recurring_schedule"].includes(name) ? []
        : { read: name };
      const run = (): Promise<{ data: unknown; error: null }> => {
        if (name === "get_dashboard" && t.dashboard == null) return new Promise(() => undefined);
        if (!t.capped || t.cap == null) return Promise.resolve({ data: answerOf(), error: null });
        return t.cap(`https://x.test/rest/v1/rpc/${name}`, { method: "POST", headers }).then(() => ({ data: answerOf(), error: null }));
      };
      const builder = {
        setHeader: (header: string, value: string) => { headers[header] = value; if (header === PRIORITY_HEADER) t.marked.push(name); return builder; },
        then: (resolve: (value: { data: unknown; error: null }) => unknown, reject: (reason: unknown) => unknown) => run().then(resolve, reject),
      };
      return builder;
    },
  }),
}));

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
  }),
}));

/** The boot's reads on a current month, in the order they are asked (home-early-reads.test.tsx's BOOT_ORDER). */
const BOOT_ORDER = [
  "cash_months", "get_dashboard", "month_forecast", "cash_month_lines", "cash_month_lines",
  "list_my_companies",
  "missing_bills", "recurring_changes", "count_transfer_matches", "count_utility_refunds", "list_jev_bookings",
  "recurring_schedule", "cash_month_to_day",
];
const ATTENTION = ["missing_bills", "recurring_changes", "count_transfer_matches", "count_utility_refunds", "list_jev_bookings", "recurring_schedule", "cash_month_to_day"];

const keptRow = (key: readonly unknown[], data: unknown, extra: Partial<KeptRow> = {}): KeptRow =>
  ({ id: hashKey(key), owner: OWNER, version: KEPT_VERSION, at: Date.now(), size: 10, key: JSON.stringify(key), data, ...extra });

function memoryStore(rows: KeptRow[]): KeptStore {
  const held = new Map(rows.map((row) => [row.id, row]));
  return {
    all: () => Promise.resolve([...held.values()]),
    ids: () => Promise.resolve([...held.keys()]),
    get: (ids) => Promise.resolve(ids.flatMap((id) => held.get(id) ?? [])),
    put: (next) => { for (const row of next) held.set(row.id, row); return Promise.resolve(); },
    remove: (ids) => { for (const id of ids) held.delete(id); return Promise.resolve(); },
    clear: () => { held.clear(); return Promise.resolve(); },
  };
}

/** A kept get_dashboard answer for another day's period: it is not the key Home reads now, but it says whether the company has the invoices. */
const DASHBOARD_KEY = ["dashboard", "off", { kind: "months3", from: "2000-01-01", to: "2000-03-31" }] as const;
/** A second period's kept dashboard. The hint reads every period and keeps the newest. */
const OLDER_DASHBOARD_KEY = ["dashboard", "off", { kind: "months3", from: "1999-10-01", to: "1999-12-31" }] as const;

function client() {
  return new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: 60_000 } } });
}

beforeEach(() => {
  t.dashboard = { read: "get_dashboard" };
  t.calls = [];
  t.sent = [];
  t.marked = [];
  t.held = [];
  t.capped = false;
  t.cap = null;
  resetShownCompanyForTests();
  setShownCompany(USER, COMPANY);
  resetKeptReadsForTests(memoryStore([]));
});

/** The real read cap in front of a fetch that answers only when released, recording the order the requests leave and which were marked. */
function useRealCap(): void {
  t.capped = true;
  const capped = withReadCap((input) => {
    const name = /\/rpc\/([a-z_0-9]+)/.exec(typeof input === "string" ? input : input instanceof URL ? input.href : input.url)?.[1] ?? "";
    t.sent.push(name);
    return new Promise<Response>((resolve) => { t.held.push({ name, release: () => { resolve(new Response("{}")); } }); });
  });
  t.cap = (input, init) => capped(input, init);
}

/** Releases held requests (one by one, as slots come free) until nothing is held and none is waiting. */
async function drain(): Promise<void> {
  for (let guard = 0; guard < 100; guard++) {
    await new Promise((resolve) => { setTimeout(resolve, 5); });
    const next = t.held.shift();
    if (next == null) return;
    next.release();
  }
}

describe("FLOW-1401: the unpaid read's place in the boot", () => {
  it("a company whose kept dashboard answer has the flag sends list_unpaid without waiting for get_dashboard, and the other reads are asked as before", async () => {
    resetKeptReadsForTests(memoryStore([keptRow(DASHBOARD_KEY, { has_open_imported_invoices: true })]));
    t.dashboard = null; // the fresh answer never comes
    startHomeReads(client(), { pathname: "/", search: "" });
    await waitFor(() => { expect(t.calls).toHaveLength(BOOT_ORDER.length + 1); });
    // The attention reads are not held for the kept look-up: every other read is asked in BOOT_ORDER, list_unpaid once, marked priority.
    expect(t.calls.filter((name) => name !== "list_unpaid")).toEqual(BOOT_ORDER);
    expect(t.calls.filter((name) => name === "list_unpaid")).toHaveLength(1);
    expect(t.marked).toContain("list_unpaid");
  });

  it("the attention reads are not held for the kept look-up: with a store that never answers, every boot read is asked at once", async () => {
    resetKeptReadsForTests({ ...memoryStore([]), ids: () => new Promise(() => undefined), get: () => new Promise(() => undefined) });
    startHomeReads(client(), { pathname: "/", search: "" });
    await waitFor(() => { expect(t.calls).toContain("cash_months"); });
    await new Promise((resolve) => { setTimeout(resolve, 20); });
    expect(t.calls).toEqual(BOOT_ORDER);
  });

  it("with the real read cap, that list_unpaid leaves ahead of every attention read", async () => {
    resetKeptReadsForTests(memoryStore([keptRow(DASHBOARD_KEY, { has_open_imported_invoices: true })]));
    t.dashboard = null;
    useRealCap();
    startHomeReads(client(), { pathname: "/", search: "" });
    await waitFor(() => { expect(t.calls).toHaveLength(BOOT_ORDER.length + 1); });
    await drain();
    const order = t.sent;
    for (const late of ATTENTION) expect(order.indexOf("list_unpaid")).toBeLessThan(order.indexOf(late));
  });

  it("a first visit (nothing kept) that says the company has the invoices sends list_unpaid when get_dashboard lands, ahead of the attention reads still queued", async () => {
    t.dashboard = { read: "get_dashboard", has_open_imported_invoices: true };
    useRealCap();
    startHomeReads(client(), { pathname: "/", search: "" });
    // Four slots are in use and the rest wait: release the first request (cash_months) and then get_dashboard.
    await waitFor(() => { expect(t.held.length).toBe(4); });
    await new Promise((resolve) => { setTimeout(resolve, 200); });
    expect(t.calls).not.toContain("list_unpaid");
    const asked = t.held.findIndex((item) => item.name === "get_dashboard");
    expect(asked).toBeGreaterThanOrEqual(0);
    t.held.splice(asked, 1)[0]?.release();
    await waitFor(() => { expect(t.calls).toContain("list_unpaid"); });
    await drain();
    // It asked for the priority lane, and left before every attention read that was queued when the flag arrived (and before the company list).
    expect(t.marked).toContain("list_unpaid");
    const at = t.sent.indexOf("list_unpaid");
    expect(at).toBeGreaterThan(t.sent.indexOf("get_dashboard"));
    expect(at).toBeLessThan(t.sent.indexOf("list_my_companies"));
    for (const late of ATTENTION) expect(at).toBeLessThan(t.sent.indexOf(late));
    expect(t.calls.filter((name) => name === "list_unpaid")).toHaveLength(1);
  });

  it("a company with no flag sends no list_unpaid, kept data or not, and the boot's reads and their order are unchanged", async () => {
    for (const rows of [[], [keptRow(DASHBOARD_KEY, { read: "get_dashboard" })], [keptRow(DASHBOARD_KEY, { has_open_imported_invoices: true }, { owner: "other|company" })]]) {
      t.calls = [];
      resetKeptReadsForTests(memoryStore(rows));
      const queryClient = client();
      startHomeReads(queryClient, { pathname: "/", search: "" });
      await waitFor(() => { expect(t.calls).toHaveLength(BOOT_ORDER.length); });
      await waitFor(() => { expect(queryClient.isFetching()).toBe(0); });
      expect(t.calls).toEqual(BOOT_ORDER);
    }
  });

  it("a kept answer with the flag that is older than a week is no hint: the unpaid read waits for get_dashboard", async () => {
    resetKeptReadsForTests(memoryStore([keptRow(DASHBOARD_KEY, { has_open_imported_invoices: true }, { at: Date.now() - 8 * 86_400_000 })]));
    t.dashboard = null;
    startHomeReads(client(), { pathname: "/", search: "" });
    await waitFor(() => { expect(t.calls).toHaveLength(BOOT_ORDER.length); });
    await new Promise((resolve) => { setTimeout(resolve, 50); });
    expect(t.calls).toEqual(BOOT_ORDER);
  });

  it("the newest kept dashboard period decides: an older period's flag does not start list_unpaid (FLOW-1401)", async () => {
    const now = Date.now();
    resetKeptReadsForTests(memoryStore([
      keptRow(OLDER_DASHBOARD_KEY, { has_open_imported_invoices: true }, { at: now - 86_400_000 }),
      keptRow(DASHBOARD_KEY, { has_open_imported_invoices: false }, { at: now }),
    ]));
    t.dashboard = null;
    startHomeReads(client(), { pathname: "/", search: "" });
    await waitFor(() => { expect(t.calls).toHaveLength(BOOT_ORDER.length); });
    await new Promise((resolve) => { setTimeout(resolve, 50); });
    expect(t.calls).toEqual(BOOT_ORDER);
  });

  it("an expired newer dashboard is skipped, so an older period's flag still starts list_unpaid (FLOW-1401)", async () => {
    const now = Date.now();
    resetKeptReadsForTests(memoryStore([
      keptRow(DASHBOARD_KEY, { has_open_imported_invoices: false }, { at: now - KEPT_MAX_AGE_MS - 86_400_000 }),
      keptRow(OLDER_DASHBOARD_KEY, { has_open_imported_invoices: true }, { at: now - 86_400_000 }),
    ]));
    t.dashboard = null;
    startHomeReads(client(), { pathname: "/", search: "" });
    await waitFor(() => { expect(t.calls.filter((name) => name === "list_unpaid")).toHaveLength(1); });
    expect(t.calls.filter((name) => name !== "list_unpaid")).toEqual(BOOT_ORDER);
  });

  it("a kept flag that is not the boolean true does not start list_unpaid (FLOW-1401)", async () => {
    for (const data of [{ has_open_imported_invoices: "true" }, { has_open_imported_invoices: 1 }, null, "true"]) {
      t.calls = [];
      resetKeptReadsForTests(memoryStore([keptRow(DASHBOARD_KEY, data)]));
      const queryClient = client();
      startHomeReads(queryClient, { pathname: "/", search: "" });
      await waitFor(() => { expect(t.calls).toHaveLength(BOOT_ORDER.length); });
      await waitFor(() => { expect(queryClient.isFetching()).toBe(0); });
      expect(t.calls).toEqual(BOOT_ORDER);
    }
    t.calls = [];
    resetKeptReadsForTests(memoryStore([keptRow(DASHBOARD_KEY, { has_open_imported_invoices: true }, { version: KEPT_VERSION + 1 })]));
    const queryClient = client();
    startHomeReads(queryClient, { pathname: "/", search: "" });
    await waitFor(() => { expect(t.calls).toHaveLength(BOOT_ORDER.length); });
    await waitFor(() => { expect(queryClient.isFetching()).toBe(0); });
    expect(t.calls).toEqual(BOOT_ORDER);
  });

  it("a kept store that throws is not a hint: list_unpaid still starts when the fresh dashboard has the flag (FLOW-1401)", async () => {
    resetKeptReadsForTests({
      ...memoryStore([]),
      ids: () => Promise.reject(new Error("store closed")),
      get: () => Promise.reject(new Error("store closed")),
    });
    t.dashboard = { read: "get_dashboard", has_open_imported_invoices: true };
    startHomeReads(client(), { pathname: "/", search: "" });
    await waitFor(() => { expect(t.calls.filter((name) => name === "list_unpaid")).toHaveLength(1); });
    expect(t.calls.filter((name) => name !== "list_unpaid")).toEqual(BOOT_ORDER);
    expect(t.calls.indexOf("list_unpaid")).toBeGreaterThan(t.calls.indexOf("get_dashboard"));
  });

  it("a kept flag that the fresh get_dashboard contradicts: list_unpaid was sent once at boot, and the cached dashboard answer is the fresh one without the flag (Home's row follows it)", async () => {
    resetKeptReadsForTests(memoryStore([keptRow(DASHBOARD_KEY, { has_open_imported_invoices: true })]));
    const queryClient = client();
    startHomeReads(queryClient, { pathname: "/", search: "" });
    await waitFor(() => { expect(queryClient.isFetching()).toBe(0); });
    expect(t.calls.filter((name) => name === "list_unpaid")).toHaveLength(1);
    expect(queryClient.getQueryData(["dashboard", "off", defaultPeriod()])).toEqual({ read: "get_dashboard" });
  });
});
