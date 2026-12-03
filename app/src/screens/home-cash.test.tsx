import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { onlineManager, QueryClient } from "@tanstack/react-query";
import { Route, Routes } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { PRIORITY_HEADER } from "../lib/read-cap";
import { shiftMonthKey } from "../period";
import { renderWithProviders } from "../test-render";
import { israelToday } from "../ui/date-math";
import { HomeScreen } from "./HomeScreen";
import { homeMonthLabel } from "./home-parts";

const rpc = vi.hoisted(() => ({
  calls: [] as Array<{ name: string; args: unknown; priority: boolean }>,
  impl: (_name: string, _args?: unknown): Promise<{ data: unknown; error: { message: string } | null }> =>
    Promise.resolve({ data: null, error: null }),
}));

vi.mock("../lib/supabase", () => ({
  getSupabase: () => ({
    rpc: (name: string, args?: unknown) => {
      const call = { name, args, priority: false };
      rpc.calls.push(call);
      const answer = rpc.impl(name, args);
      // FLOW-1346: like the real builder, the call can carry a header; the cap's priority marker is noted.
      return Object.assign(answer, { setHeader: (header: string) => { if (header === PRIORITY_HEADER) call.priority = true; return answer; } });
    },
  }),
}));

const current = israelToday().slice(0, 7);
const month = (back: number) => shiftMonthKey(current, -back);

function currencyRow(inMinor: number, outMinor: number, profit: number) {
  return {
    currency: "ILS",
    in_minor: inMinor,
    out_minor: outMinor,
    net_minor: inMinor - outMinor,
    profit_minor: profit,
    excluded_count: 0,
    excluded_in_minor: 0,
    excluded_out_minor: 0,
    // FLOW-418: what profit leaves out, by category, as the server sends it.
    not_in_profit_categories: [
      { name: "שיפוץ והשבחה", amount_minor: -440_000 },
      { name: "השקעת בעלים", amount_minor: 200_000 },
    ],
  };
}

// Invented figures only (frame b's).
const cash = {
  basis: "paid",
  base_currency: "ILS",
  months: [
    { month: `${month(0)}-01`, by_currency: [currencyRow(1_800_000, 1_480_000, 560_000)] },
    { month: `${month(1)}-01`, by_currency: [currencyRow(1_650_000, 1_765_000, 210_000)] },
    { month: `${month(2)}-01`, by_currency: [currencyRow(1_720_000, 1_480_000, 390_000)] },
    { month: `${month(3)}-01`, by_currency: [currencyRow(1_700_000, 1_520_000, 330_000)] },
  ],
};

/** `openInvoices`: FLOW-1392's flag, set only for a company whose list_unpaid answers a row (the key is absent otherwise). */
function dashboard(reviewCount: number, openInvoices = false) {
  return {
    ...(openInvoices ? { has_open_imported_invoices: true } : {}),
    company_id: "co",
    name: "חברה לדוגמה",
    vat_registered: true,
    basis: "invoiced",
    from: `${current}-01`,
    to: israelToday(),
    income_agorot: 1_000_000,
    direct_agorot: 400_000,
    shared_agorot: 0,
    overhead_agorot: 0,
    expense_agorot: 400_000,
    net_profit_agorot: 600_000,
    prev_income_agorot: null,
    prev_expense_agorot: null,
    prev_net_agorot: null,
    active_projects: 1,
    review_count: reviewCount,
    projects: [],
    by_currency: [],
  };
}

function wrap(reviewCount = 0, path = "/", answers: Record<string, unknown> = {}) {
  rpc.impl = (name) => {
    if (name in answers) return Promise.resolve({ data: answers[name], error: null });
    if (name === "cash_months") return Promise.resolve({ data: cash, error: null });
    if (name === "get_dashboard") return Promise.resolve({ data: dashboard(reviewCount), error: null });
    if (name === "list_unpaid" || name === "list_missing_bills" || name === "recurring_schedule") return Promise.resolve({ data: [], error: null });
    return Promise.resolve({ data: null, error: null });
  };
  return renderWithProviders(
    <Routes>
      <Route path="/" element={<HomeScreen />} />
    </Routes>,
    { route: path },
  );
}

beforeEach(() => {
  rpc.calls = [];
});

function bandOf(): HTMLElement {
  const band = document.querySelector(".ui-band");
  if (!(band instanceof HTMLElement)) throw new Error("no band");
  return band;
}

describe("Home's forecast row (FLOW-1008)", () => {
  it("shows the תזרים צפוי screen's own number: still to come, the owner's edits, a supplier bill as money out", async () => {
    rpc.impl = (name) => {
      const data: Record<string, unknown> = {
        cash_months: cash,
        get_dashboard: dashboard(0),
        list_missing_bills: [],
        recurring_schedule: [],
        mcp_company_loan_currency: "ILS",
        // FLOW-1314: one read, as the database sends it (no currency, expected_on, late_days or null field). Still to come: a ₪500
        // invoice and the owner's ₪100 added line in; the ₪250 power charge and a ₪200 supplier bill out (the water bill is removed).
        month_forecast: {
          month: current,
          base: "ILS",
          overrides: [],
          build: {
            items: [
              { key: "party:expense:p-power:ILS", direction: "expense", kind: "recurring", name: "Example Power", usual: 25_000, minor: 25_000, day: 28, project_id: "pj-1", pace: "month", moved_out: false, overridden: false },
              { key: "invoice:inv-1", direction: "income", kind: "invoice", name: "Example Client", usual: 50_000, minor: 50_000, description: "Invoice 1", moved_out: false, overridden: false },
              { key: "invoice:bill-1", direction: "expense", kind: "invoice", name: "Example Supplier", usual: 20_000, minor: 20_000, description: "Bill 1", moved_out: false, overridden: false },
              { key: "added:e-1", direction: "income", kind: "added", name: "Utility refund", usual: 10_000, minor: 10_000, category_id: "c-refund", project_id: "pj-1", pace: "month", line_start: current, moved_out: false, overridden: false },
            ],
            income: ["invoice:inv-1", "added:e-1"],
            expense: ["party:expense:p-power:ILS", "invoice:bill-1"],
            moved: [],
            small: [],
            incomeTotal: 60_000,
            expenseTotal: 45_000,
            changed: 0,
          },
        },
      };
      return Promise.resolve({ data: data[name] ?? null, error: null });
    };
    renderWithProviders(<Routes><Route path="/" element={<HomeScreen />} /></Routes>, { route: "/" });
    // ₪3,200 today + ₪500 invoice + ₪100 added line − ₪250 power − ₪200 supplier bill; the removed water bill is out.
    const row = await screen.findByRole("link", { name: "תזרים צפוי לסוף החודש" });
    await waitFor(() => { expect(within(row).getByText("₪3,350")).toBeInTheDocument(); });
  });
});

// FLOW-1353 (owner, 2026-11-29: "Start them at boot, measure"; was FLOW-1019's wait for first paint): the forecast starts at mount. FLOW-1362: so do the lines, in the books currency (no p_currency), without waiting for cash_months.
describe("Home's cold load (FLOW-1019, FLOW-1353)", () => {
  it("sends no list_unpaid for a company without imported invoices (FLOW-1392), starts the forecast and the month lines at mount, each once, and not the overrides or currency month_forecast returns (FLOW-1362)", async () => {
    let releaseCash: () => void = () => undefined;
    const cashHeld = new Promise<void>((resolve) => { releaseCash = resolve; });
    rpc.impl = (name) => {
      if (name === "cash_months") return cashHeld.then(() => ({ data: cash, error: null }));
      if (name === "get_dashboard") return Promise.resolve({ data: dashboard(0), error: null });
      if (name === "list_unpaid" || name === "list_missing_bills" || name === "recurring_schedule") return Promise.resolve({ data: [], error: null });
      return Promise.resolve({ data: null, error: null });
    };
    renderWithProviders(<Routes><Route path="/" element={<HomeScreen />} /></Routes>, { route: "/" });
    await waitFor(() => { expect(rpc.calls.some((c) => c.name === "get_dashboard")).toBe(true); });
    // Home's figures are not drawn yet. FLOW-1353: the forecast is already out (it needs only the month); FLOW-1362: so are the lines (the books currency is the server's default).
    await waitFor(() => { expect(rpc.calls.some((c) => c.name === "month_forecast")).toBe(true); });
    await waitFor(() => { expect(rpc.calls.filter((c) => c.name === "cash_month_lines")).toHaveLength(2); });
    releaseCash();
    await screen.findByText("תזרים · עד היום");
    // FLOW-1362: the late row takes the month's overrides and the currency from month_forecast: neither is read again.
    for (const name of ["forecast_overrides_for", "mcp_company_loan_currency"]) expect(rpc.calls.some((c) => c.name === name)).toBe(false);
    // FLOW-1314: the forecast is one request, with the month and today's date.
    expect(rpc.calls.filter((c) => c.name === "month_forecast").map((c) => c.args)).toEqual([{ p_month: current, p_today: israelToday() }]);
    for (const name of ["expected_months", "company_forecast_edits_for"]) expect(rpc.calls.some((c) => c.name === name)).toBe(false);
    // FLOW-1036: the one-off group's lines, both sides of this month, once each, in the books currency (FLOW-1362: no p_currency, the server's default).
    expect(rpc.calls.filter((c) => c.name === "cash_month_lines").map((c) => c.args)).toEqual([
      { p_month: `${current}-01`, p_side: "in", p_limit: 20, p_offset: 0 },
      { p_month: `${current}-01`, p_side: "out", p_limit: 20, p_offset: 0 },
    ]);
    // FLOW-1392: the dashboard carries no has_open_imported_invoices, so the list that only imported invoices fill is not asked for.
    expect(rpc.calls.some((c) => c.name === "list_unpaid")).toBe(false);
    expect(screen.queryByRole("link", { name: /חשבוני(ת|ות) פתוח/ })).toBeNull();
    // FLOW-1056: next month's forecast is read on next month only.
    expect(rpc.calls.some((c) => c.name === "company_next_month_inputs")).toBe(false);
  });
});

// FLOW-1392: a company whose get_dashboard says it has open imported invoices reads list_unpaid (once, behind the dashboard) and Home draws
// its unpaid row as it always did; a company without the flag sends no list_unpaid and draws no unpaid row.
describe("Home's unpaid row (FLOW-1392)", () => {
  const invoice = (id: string, gross: number, extra: Record<string, unknown> = {}) => ({
    id, description: `Invoice ${id}`, doc_date: "2026-10-01", project_name: null, customer_name: "Example Client",
    open_gross_agorot: gross, open_net_agorot: gross, currency: "ILS", direction: "income", ...extra,
  });
  const answers = (openInvoices: boolean, rows: unknown[]) => (name: string) => {
    if (name === "cash_months") return Promise.resolve({ data: cash, error: null });
    if (name === "get_dashboard") return Promise.resolve({ data: dashboard(0, openInvoices), error: null });
    if (name === "list_unpaid") return Promise.resolve({ data: rows, error: null });
    if (name === "missing_bills" || name === "list_missing_bills" || name === "recurring_schedule" || name === "list_jev_bookings") return Promise.resolve({ data: [], error: null });
    if (name === "count_transfer_matches") return Promise.resolve({ data: 0, error: null });
    return Promise.resolve({ data: null, error: null });
  };

  it("with the flag on, reads list_unpaid once and draws the open count as before (a marked-paid row is out of it, a second currency's invoice is in)", async () => {
    rpc.impl = answers(true, [invoice("a", 2_000_000), invoice("b", 340_000), invoice("c", 100_000, { marked_paid_at: "2026-10-05T00:00:00Z" }), invoice("d", 90_000, { currency: "USD" })]);
    renderWithProviders(<Routes><Route path="/" element={<HomeScreen />} /></Routes>, { route: "/" });
    const link = await screen.findByRole("link", { name: /^3 חשבוניות פתוחות/ });
    expect(link).toHaveAttribute("href", "/unpaid");
    expect(rpc.calls.filter((c) => c.name === "list_unpaid")).toHaveLength(1);
  });

  it("with the flag on and one ILS invoice, draws the single-invoice row with its amount", async () => {
    rpc.impl = answers(true, [invoice("a", 2_340_000)]);
    renderWithProviders(<Routes><Route path="/" element={<HomeScreen />} /></Routes>, { route: "/" });
    expect(await screen.findByRole("link", { name: /^חשבונית פתוחה אחת · ₪23,400/ })).toHaveAttribute("href", "/unpaid");
    expect(rpc.calls.filter((c) => c.name === "list_unpaid")).toHaveLength(1);
  });

  it("with the flag off, does not draw a kept unpaid answer (the company no longer has an open imported invoice)", async () => {
    rpc.impl = answers(false, []);
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    client.setQueryData(["unpaid", "off"], [invoice("a", 2_340_000)]);
    renderWithProviders(<Routes><Route path="/" element={<HomeScreen />} /></Routes>, { route: "/", client });
    await screen.findByText("תזרים · עד היום");
    await waitFor(() => { expect(rpc.calls.some((c) => c.name === "get_dashboard")).toBe(true); });
    await new Promise((resolve) => { setTimeout(resolve, 30); });
    expect(screen.queryByRole("link", { name: /חשבוני(ת|ות) פתוח/ })).toBeNull();
    expect(rpc.calls.some((c) => c.name === "list_unpaid")).toBe(false);
  });

  it("with the flag off, sends no list_unpaid and draws no unpaid row, whatever the list would hold", async () => {
    rpc.impl = answers(false, [invoice("a", 2_340_000)]);
    renderWithProviders(<Routes><Route path="/" element={<HomeScreen />} /></Routes>, { route: "/" });
    await screen.findByText("תזרים · עד היום");
    await new Promise((resolve) => { setTimeout(resolve, 30); });
    expect(rpc.calls.some((c) => c.name === "get_dashboard")).toBe(true);
    expect(rpc.calls.some((c) => c.name === "list_unpaid")).toBe(false);
    expect(screen.queryByRole("link", { name: /חשבוני(ת|ות) פתוח/ })).toBeNull();
  });
});

// FLOW-1346 (owner, 2026-11-28): the attention counts start at mount as before; cash_years waits for first paint; the
// forecast and the month's two line lists (first view) are marked priority, so the cap sends them ahead of the queued counts.
// FLOW-1353 (owner, 2026-11-29): the forecast starts at mount; only cash_years waits for the figures. FLOW-1362: the lists start at mount too.
const ATTENTION_COUNTS = ["list_jev_bookings", "recurring_changes", "count_transfer_matches", "count_utility_refunds"];

describe("Home's cold read order (FLOW-1346, FLOW-1353)", () => {
  it("starts the counts, the forecast and the lists at mount, cash_years after the figures draw, and marks the forecast and the lines priority", async () => {
    let releaseCash: () => void = () => undefined;
    const cashHeld = new Promise<void>((resolve) => { releaseCash = resolve; });
    rpc.impl = (name) => {
      if (name === "cash_months") return cashHeld.then(() => ({ data: cash, error: null }));
      if (name === "get_dashboard") return Promise.resolve({ data: dashboard(0), error: null });
      if (name === "count_transfer_matches") return Promise.resolve({ data: 0, error: null });
      if (name === "list_unpaid" || name === "missing_bills" || name === "list_jev_bookings" || name === "recurring_schedule") return Promise.resolve({ data: [], error: null });
      return Promise.resolve({ data: null, error: null });
    };
    const names = () => rpc.calls.map((c) => c.name);
    renderWithProviders(<Routes><Route path="/" element={<HomeScreen />} /></Routes>, { route: "/" });
    // At mount, with cash_months held: the counts, the late bills, the forecast and the two lists go out; cash_years has not.
    await waitFor(() => { expect(names()).toEqual(expect.arrayContaining([...ATTENTION_COUNTS, "missing_bills", "month_forecast"])); });
    await waitFor(() => { expect(names().filter((name) => name === "cash_month_lines")).toHaveLength(2); });
    expect(names()).not.toContain("cash_years");
    // FLOW-1392: and no list_unpaid, the dashboard says this company has no imported invoice.
    expect(names()).not.toContain("list_unpaid");
    // FLOW-1362: the overrides and the currency come with month_forecast, so a cold Home sends neither read.
    for (const name of ["forecast_overrides_for", "mcp_company_loan_currency"]) expect(names()).not.toContain(name);
    releaseCash();
    await screen.findByText("תזרים · עד היום");
    await waitFor(() => { expect(names()).toContain("cash_years"); });
    expect(names().filter((name) => name === "month_forecast")).toHaveLength(1);
    // The order of issue: the forecast before the lists, the lists before cash_years.
    expect(names().indexOf("month_forecast")).toBeLessThan(names().indexOf("cash_month_lines"));
    expect(names().indexOf("cash_month_lines")).toBeLessThan(names().indexOf("cash_years"));
    // Only the forecast and Home's two lists are marked; the counts and the rest are normal reads.
    const marked = rpc.calls.filter((c) => c.priority).map((c) => c.name).sort();
    expect(marked).toEqual(["cash_month_lines", "cash_month_lines", "month_forecast"]);
  });
});

describe("Home on next month (FLOW-1056)", () => {
  it("opens on ?month= next month with the forecast's band and its reads, no attention reads drawn, and steps back", async () => {
    const next = shiftMonthKey(current, 1);
    wrap(3, `/?month=${next}`);
    expect(await screen.findByText(`תזרים צפוי · ${homeMonthLabel(next).split(" ")[0] ?? ""}`)).toBeInTheDocument();
    expect(within(bandOf()).getByText(homeMonthLabel(next))).toBeInTheDocument();
    // FLOW-1308: next month is one company_forecast read of its rows, with the Israel day.
    await waitFor(() => { expect(rpc.calls.some((c) => c.name === "company_forecast")).toBe(true); });
    expect(rpc.calls.filter((c) => c.name === "company_forecast").map((c) => c.args)).toEqual([{ p_months: [next], p_detail: "rows", p_today: israelToday() }]);
    // This sample's reads come back empty: the list says the forecast did not load, with its retry; the band stays.
    expect(await screen.findByRole("button", { name: "נסו שוב" })).toBeInTheDocument();
    expect(screen.queryByRole("heading", { name: "דורש טיפול" })).toBeNull();
    // FLOW-1066: the forecast runs 12 months on, so next month's later arrow is on.
    expect(within(bandOf()).getByRole("button", { name: "חודש הבא" })).not.toHaveAttribute("aria-disabled", "true");
    fireEvent.click(within(bandOf()).getByRole("button", { name: "חודש קודם" }));
    expect(await screen.findByText("תזרים · עד היום")).toBeInTheDocument();
  });

  it("a month after next month is one company_forecast read of that month (FLOW-1308)", async () => {
    const later = shiftMonthKey(current, 2);
    wrap(3, `/?month=${later}`);
    await waitFor(() => { expect(rpc.calls.some((c) => c.name === "company_forecast")).toBe(true); });
    expect(rpc.calls.filter((c) => c.name === "company_forecast").map((c) => c.args)).toEqual([{ p_months: [later], p_detail: "rows", p_today: israelToday() }]);
  });

  it("draws next month's band, income note and rows from the one read, with none of the four it replaced (FLOW-1308)", async () => {
    const next = shiftMonthKey(current, 1);
    const row = (key: string, name: string, minor: number, extra: Record<string, unknown> = {}) => ({ key, kind: "recurring", direction: minor > 0 ? "income" : "expense", name, date: `${next}-05`, minor, ...extra });
    const part = (extra: Record<string, unknown>) => ({ cash_only_minor: 0, average_months: 3, removed: [], arrived: [], loan_cash: [], ...extra });
    const facts = { rows: 1, recurring: 1, rent: 1, name: "Example Tenant" };
    const answer = {
      today: israelToday(),
      currency: "ILS",
      months: [{
        month: next, income_minor: 500_000, expense_minor: 300_000, net_minor: 200_000, cash_only_minor: 0, projects: 1, general: true, income: facts,
        parts: [
          part({ project_id: "pj-1", income_minor: 500_000, expense_minor: 0, rows: [row("rec:income:s-rent", "Example Tenant", 500_000, { category_id: "c-rent" })] }),
          part({ income_minor: 0, expense_minor: 300_000, rows: [row("rec:expense:s-power", "Example Power", -300_000)] }),
        ],
        skipped: [],
      }],
      income: facts,
      split_keys: [],
    };
    wrap(0, `/?month=${next}`, { company_forecast: answer });
    expect(await screen.findByText("Example Tenant")).toBeInTheDocument();
    expect(screen.getByText("Example Power")).toBeInTheDocument();
    // companyIncomeNote's "one rent": the band's line under the income, from the counts the database gave.
    expect(within(bandOf()).getByText("שכירות קבועה אחת")).toBeInTheDocument();
    expect(rpc.calls.filter((c) => c.name === "company_forecast")).toHaveLength(1);
    for (const name of ["company_next_month_inputs", "expected_months"]) expect(rpc.calls.some((c) => c.name === name)).toBe(false);
  });

  it("reads a past month's own lines for its activity, and not the schedule's month", async () => {
    wrap(0, `/?month=${month(1)}`);
    expect(await screen.findByText("תזרים · חודש סגור")).toBeInTheDocument();
    await waitFor(() => { expect(rpc.calls.filter((c) => c.name === "cash_month_lines")).toHaveLength(2); });
    expect(rpc.calls.find((c) => c.name === "cash_month_lines")?.args).toMatchObject({ p_month: `${month(1)}-01` });
    expect(screen.getByRole("heading", { name: `הפעילות ב${homeMonthLabel(month(1)).split(" ")[0] ?? ""}` })).toBeInTheDocument();
  });

  it("goes no further than the forecast's last month (FLOW-1066): a later ?month= is that month, its later arrow off", async () => {
    const last = shiftMonthKey(current, 12);
    wrap(0, `/?month=${shiftMonthKey(current, 13)}`);
    expect(await screen.findByText(`תזרים צפוי · ${homeMonthLabel(last).split(" ")[0] ?? ""}`)).toBeInTheDocument();
    expect(within(bandOf()).getByText(homeMonthLabel(last))).toBeInTheDocument();
    expect(within(bandOf()).getByRole("button", { name: "חודש הבא" })).toHaveAttribute("aria-disabled", "true");
  });

  it("reads the forecast from the first render when Home is opened again with its data cached", async () => {
    const { client, unmount } = wrap();
    await screen.findByText("תזרים · עד היום");
    await waitFor(() => { expect(rpc.calls.some((c) => c.name === "month_forecast")).toBe(true); });
    unmount();
    rpc.calls = [];
    renderWithProviders(<Routes><Route path="/" element={<HomeScreen />} /></Routes>, { route: "/", client });
    // The figures are cached, so the forecast is read from the first render, with no idle wait.
    expect(screen.getByText("תזרים · עד היום")).toBeInTheDocument();
    expect(client.getQueryCache().find({ queryKey: ["month-forecast", "off", "answer", current] })?.isDisabled()).toBe(false);
  });
});

// FLOW-1252: the late rows are drawn on the current month only, so another month reads neither the late bills nor this month's overrides.
describe("Home's late bills by month (FLOW-1252)", () => {
  it("opened on a past month, sends none of missing_bills, forecast_overrides_for and month_forecast", async () => {
    wrap(0, `/?month=${month(1)}`);
    expect(await screen.findByText("תזרים · חודש סגור")).toBeInTheDocument();
    // The month's own lines go out at mount (FLOW-1362): once they went out, the late read had its turn.
    await waitFor(() => { expect(rpc.calls.filter((c) => c.name === "cash_month_lines")).toHaveLength(2); });
    for (const name of ["missing_bills", "forecast_overrides_for", "month_forecast"]) expect(rpc.calls.some((c) => c.name === name)).toBe(false);
  });

  it("on the current month, reads the late bills, and this month's overrides from month_forecast alone (FLOW-1362)", async () => {
    wrap(0, "/");
    await screen.findByText("תזרים · עד היום");
    await waitFor(() => { expect(rpc.calls.some((c) => c.name === "missing_bills")).toBe(true); });
    await waitFor(() => { expect(rpc.calls.some((c) => c.name === "month_forecast")).toBe(true); });
    expect(rpc.calls.some((c) => c.name === "forecast_overrides_for")).toBe(false);
  });
});

// FLOW-1259: on the current month the late bills and this month's overrides start at mount, while Home's figures are still held.
// FLOW-1362: the overrides come with month_forecast (and so does the currency), so there is no read of their own.
describe("Home's late reads at mount (FLOW-1259, FLOW-1362)", () => {
  it("starts missing_bills and month_forecast before the figures draw, and sends neither forecast_overrides_for nor mcp_company_loan_currency", async () => {
    let releaseCash: () => void = () => undefined;
    const cashHeld = new Promise<void>((resolve) => { releaseCash = resolve; });
    rpc.impl = (name) => {
      if (name === "cash_months") return cashHeld.then(() => ({ data: cash, error: null }));
      if (name === "get_dashboard") return Promise.resolve({ data: dashboard(0), error: null });
      if (name === "list_unpaid" || name === "missing_bills" || name === "recurring_schedule") return Promise.resolve({ data: [], error: null });
      return Promise.resolve({ data: null, error: null });
    };
    renderWithProviders(<Routes><Route path="/" element={<HomeScreen />} /></Routes>, { route: "/" });
    await waitFor(() => { expect(rpc.calls.some((c) => c.name === "month_forecast")).toBe(true); });
    await waitFor(() => { expect(rpc.calls.some((c) => c.name === "missing_bills")).toBe(true); });
    // Home's figures are not drawn yet.
    expect(screen.queryByText("תזרים · עד היום")).toBeNull();
    releaseCash();
    await screen.findByText("תזרים · עד היום");
    // FLOW-1314, FLOW-1362: month_forecast carries the overrides and the currency in its own answer, so the late row asks for neither.
    for (const name of ["forecast_overrides_for", "mcp_company_loan_currency"]) expect(rpc.calls.some((c) => c.name === name)).toBe(false);
    expect(rpc.calls.filter((c) => c.name === "missing_bills")).toHaveLength(1);
    expect(rpc.calls.filter((c) => c.name === "month_forecast")).toHaveLength(1);
  });
});

// FLOW-1253, FLOW-1362: a cold Home's request set on the current month. month_forecast returns the overrides and the company's currency, so the late row
// reads neither forecast_overrides_for nor mcp_company_loan_currency: two requests fewer.
describe("Home's cold request set (FLOW-1253, FLOW-1362)", () => {
  it("sends each read once, with no forecast_overrides_for and no mcp_company_loan_currency", async () => {
    rpc.impl = (name) => {
      if (name === "cash_months") return Promise.resolve({ data: cash, error: null });
      if (name === "get_dashboard") return Promise.resolve({ data: dashboard(0), error: null });
      if (name === "list_unpaid" || name === "missing_bills" || name === "recurring_schedule") return Promise.resolve({ data: [], error: null });
      return Promise.resolve({ data: null, error: null });
    };
    renderWithProviders(<Routes><Route path="/" element={<HomeScreen />} /></Routes>, { route: "/" });
    await screen.findByText("תזרים · עד היום");
    await waitFor(() => { expect(rpc.calls.filter((c) => c.name === "cash_month_lines")).toHaveLength(2); });
    const names = rpc.calls.map((c) => c.name);
    for (const name of ["forecast_overrides_for", "mcp_company_loan_currency"]) expect(names).not.toContain(name);
    for (const name of ["month_forecast", "missing_bills", "cash_months", "get_dashboard"]) expect(names.filter((n) => n === name)).toHaveLength(1);
  });
});

describe("Home's forecast row while it loads (FLOW-1031)", () => {
  it("keeps the row's place until the read answers, and lets it go when the read fails", async () => {
    let failForecast: () => void = () => undefined;
    const held = new Promise<void>((resolve) => { failForecast = resolve; });
    rpc.impl = (name) => {
      if (name === "cash_months") return Promise.resolve({ data: cash, error: null });
      if (name === "get_dashboard") return Promise.resolve({ data: dashboard(0), error: null });
      if (name === "list_unpaid" || name === "list_missing_bills" || name === "recurring_schedule") return Promise.resolve({ data: [], error: null });
      if (name === "month_forecast") return held.then(() => ({ data: null, error: { message: "boom" } }));
      return Promise.resolve({ data: null, error: null });
    };
    renderWithProviders(<Routes><Route path="/" element={<HomeScreen />} /></Routes>, { route: "/" });
    await screen.findByText("תזרים · עד היום");
    const band = bandOf();
    // Drawn before the forecast is read: the row's box, a bar for its figure, and no link yet.
    expect(band.querySelector(".ui-home-forecast .ui-skel-forecast-value")).not.toBeNull();
    expect(screen.queryByRole("link", { name: "תזרים צפוי לסוף החודש" })).toBeNull();
    failForecast();
    await waitFor(() => { expect(band.querySelector(".ui-home-forecast")).toBeNull(); }, { timeout: 5000 });
  });
});

describe("Home's cash (FLOW-364: the redesigned Home)", () => {
  it("shows the month in the band with its net, נכנס and יצא, and no split card (FLOW-1036)", async () => {
    wrap();
    await screen.findByText("תזרים · עד היום");
    const band = bandOf();
    expect(within(band).getByText("₪3,200")).toBeInTheDocument();
    expect(within(band).getByText(homeMonthLabel(current))).toBeInTheDocument();
    expect(screen.getByText("תזרים · עד היום")).toBeInTheDocument();
    expect(rpc.calls.find((c) => c.name === "cash_months")?.args).toEqual({ p_months: 4 });
    const incoming = screen.getByRole("link", { name: /^נכנס/ });
    expect(incoming).toHaveAttribute("href", `/cash/${current}/in/ILS`);
    expect(screen.getByRole("link", { name: /^יצא/ })).toHaveAttribute("href", `/cash/${current}/out/ILS`);
    // FLOW-1036: the split card, the next-month card and the reports card left Home; profit is in דוחות.
    expect(screen.queryByText("ממה מורכב התזרים")).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /^רווח החודש/ })).not.toBeInTheDocument();
    expect(screen.queryByRole("heading", { name: "החודש הבא" })).not.toBeInTheDocument();
    expect(await screen.findByRole("region", { name: "תנועות החודש" })).toBeInTheDocument();
    // No profit band, period pill or projects: those are the profit view's.
    expect(screen.queryByRole("button", { name: /בחירת תקופה/ })).not.toBeInTheDocument();
    expect(screen.queryByRole("heading", { name: "פרויקטים" })).not.toBeInTheDocument();
    // FLOW-364: the old earlier-months list and its two links are gone (the board's Home has nothing there).
    expect(screen.queryByRole("heading", { name: "חודשים קודמים" })).not.toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "לכל החודשים" })).not.toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "לכל הקבועים" })).not.toBeInTheDocument();
  });

  it("says in the band which moment the figures are from when the network drops (FLOW-958)", async () => {
    wrap();
    await screen.findByText("תזרים · עד היום");
    expect(document.querySelector(".ui-band-offline")).toBeNull();
    try {
      act(() => {
        onlineManager.setOnline(false);
      });
      expect(await screen.findByText(/אין חיבור · מוצג המצב מ־/)).toBeInTheDocument();
      expect(within(bandOf()).getByText("₪3,200")).toBeInTheDocument();
    } finally {
      act(() => {
        onlineManager.setOnline(true);
      });
    }
    await waitFor(() => {
      expect(document.querySelector(".ui-band-offline")).toBeNull();
    });
  });

  it("reads a past month in the darker band, with a way back to the current month", async () => {
    wrap(0, `/?month=${month(1)}`);
    await screen.findByText("תזרים · חודש סגור");
    const back = screen.getByRole("link", { name: /^חזרה ל/ });
    expect(back).toHaveAttribute("href", "/");
    expect(bandOf()).toHaveClass("ui-band-past");
    expect(within(bandOf()).getByText("−₪1,150")).toBeInTheDocument();
    expect(screen.getByText(`שינוי מול ${homeMonthLabel(month(2)).split(" ")[0] ?? ""}, חודש מלא`)).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: /^הוספה/ })).not.toBeInTheDocument();
  });

  it("keeps the attention cards when something waits, and hides them when nothing does (design lead)", async () => {
    const first = wrap(7);
    expect(await screen.findByRole("link", { name: "7 פריטים ממתינים לאישור" })).toHaveAttribute("href", "/review");
    expect(screen.getByRole("heading", { name: "דורש טיפול" })).toBeInTheDocument();
    first.unmount();
    wrap(0);
    await screen.findByText("תזרים · עד היום");
    expect(screen.queryByRole("link", { name: /לאישור/ })).not.toBeInTheDocument();
    expect(screen.queryByRole("heading", { name: "דורש טיפול" })).not.toBeInTheDocument();
  });
});

describe("Home's first paint waits on cash_months alone", () => {
  /** get_dashboard answers only when the test says so. */
  function held(cashAnswer: unknown) {
    let answer: (value: { data: unknown; error: null }) => void = () => undefined;
    rpc.impl = (name) => {
      if (name === "cash_months") return Promise.resolve({ data: cashAnswer, error: null });
      if (name === "get_dashboard") return new Promise((resolve) => { answer = resolve; });
      if (name === "list_unpaid" || name === "list_missing_bills" || name === "recurring_schedule") return Promise.resolve({ data: [], error: null });
      return Promise.resolve({ data: null, error: null });
    };
    renderWithProviders(<HomeScreen />);
    return (data: unknown) => { answer({ data, error: null }); };
  }

  it("draws the month before get_dashboard answers, then adds the review count", async () => {
    const answer = held(cash);
    await screen.findByText("תזרים · עד היום");
    expect(within(bandOf()).getByText("₪3,200")).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: /לאישור/ })).not.toBeInTheDocument();
    answer(dashboard(3));
    expect(await screen.findByRole("link", { name: "3 פריטים ממתינים לאישור" })).toHaveAttribute("href", "/review");
  });

  it("keeps the skeleton, not the empty state, while a company with no recent cash line waits for get_dashboard to decide", async () => {
    const answer = held({ ...cash, months: cash.months.map((row) => ({ ...row, by_currency: [] })) });
    await waitFor(() => { expect(rpc.calls.map((c) => c.name)).toContain("cash_months"); });
    await act(async () => { await new Promise((resolve) => setTimeout(resolve, 30)); });
    expect(document.querySelector("[aria-busy=\"true\"]")).not.toBeNull();
    expect(screen.queryByRole("heading", { name: "חברו את הבנק" })).not.toBeInTheDocument();
    // get_dashboard decides: this company has books (the month's profit), so Home draws them.
    answer(dashboard(0));
    await screen.findByText("תזרים · עד היום");
    expect(screen.queryByRole("heading", { name: "חברו את הבנק" })).not.toBeInTheDocument();
  });

  it("says the review count failed, with a retry, when get_dashboard fails after cash drew the books", async () => {
    let fail = true;
    rpc.impl = (name) => {
      if (name === "cash_months") return Promise.resolve({ data: cash, error: null });
      if (name === "get_dashboard") return Promise.resolve(fail ? { data: null, error: { message: "db down" } } : { data: dashboard(4), error: null });
      if (name === "list_unpaid" || name === "list_missing_bills" || name === "recurring_schedule") return Promise.resolve({ data: [], error: null });
      return Promise.resolve({ data: null, error: null });
    };
    renderWithProviders(<HomeScreen />);
    await screen.findByText("תזרים · עד היום");
    expect(await screen.findByText("לא הצלחנו לטעון.")).toBeInTheDocument();
    fail = false;
    fireEvent.click(screen.getByRole("button", { name: "נסו שוב" }));
    expect(await screen.findByRole("link", { name: "4 פריטים ממתינים לאישור" })).toBeInTheDocument();
    expect(screen.queryByText("לא הצלחנו לטעון.")).not.toBeInTheDocument();
  });
});

describe("Home's lines (FLOW-1189)", () => {
  // Invented lines; a page answers what the call asks for (p_limit, p_offset), as cash_month_lines does.
  function line(id: string, side: "in" | "out") {
    return {
      transaction_id: `${side}-${id}`,
      part: "principal",
      description: `Example line ${id}`,
      supplier_name: "Example Supplier",
      project_name: null,
      category_name: "Example category",
      doc_date: `${current}-02`,
      cash_month_date: `${current}-03`,
      currency: "ILS",
      amount_minor: 1_000,
      side,
      shared: false,
      source: "mercury",
      kept_out: false,
      recurring: false,
    };
  }

  function linesPage(args: unknown, side: "in" | "out", total: number) {
    const { p_limit: limit, p_offset: offset } = args as { p_limit: number; p_offset: number };
    const count = Math.max(0, Math.min(limit, total - offset));
    return { rows: Array.from({ length: count }, (_, i) => line(String(offset + i), side)), has_more: offset + limit < total };
  }

  function readLines(totals: { in: number; out: number }) {
    rpc.impl = (name, args) => {
      if (name === "cash_months") return Promise.resolve({ data: cash, error: null });
      if (name === "get_dashboard") return Promise.resolve({ data: dashboard(0), error: null });
      if (name === "cash_month_lines") {
        const side = (args as { p_side: "in" | "out" }).p_side;
        return Promise.resolve({ data: linesPage(args, side, totals[side]), error: null });
      }
      if (name === "list_unpaid" || name === "list_missing_bills" || name === "recurring_schedule") return Promise.resolve({ data: [], error: null });
      return Promise.resolve({ data: null, error: null });
    };
  }

  it("asks for 20 lines a side and no further page (the month's lines screen keeps 200)", async () => {
    readLines({ in: 45, out: 45 });
    renderWithProviders(<Routes><Route path="/" element={<HomeScreen />} /></Routes>, { route: "/" });
    await waitFor(() => { expect(rpc.calls.filter((c) => c.name === "cash_month_lines")).toHaveLength(2); });
    const reads = rpc.calls.filter((c) => c.name === "cash_month_lines").map((c) => c.args as { p_side: string; p_limit: number; p_offset: number });
    expect(reads.map((read) => [read.p_side, read.p_limit, read.p_offset]).sort()).toEqual([["in", 20, 0], ["out", 20, 0]]);
  });

  it("the current month has no more row: the band's money in / money out rows open its lines", async () => {
    readLines({ in: 3, out: 45 });
    renderWithProviders(<Routes><Route path="/" element={<HomeScreen />} /></Routes>, { route: "/" });
    await waitFor(() => { expect(rpc.calls.filter((c) => c.name === "cash_month_lines")).toHaveLength(2); });
    await screen.findByRole("link", { name: "כל הקבועים" });
    await screen.findAllByText(/Example (line|Supplier)/);
    expect(screen.queryByRole("link", { name: "כל התנועות" })).not.toBeInTheDocument();
  });

  it("a past month with more than 20 lines a side ends with its lines row (FLOW-1056), and reads no further page", async () => {
    readLines({ in: 21, out: 3 });
    renderWithProviders(<Routes><Route path="/" element={<HomeScreen />} /></Routes>, { route: `/?month=${month(1)}` });
    const more = await screen.findByRole("link", { name: `כל התנועות ב${homeMonthLabel(month(1)).split(" ")[0] ?? ""}` });
    expect(more).toHaveAttribute("href", `/cash/${month(1)}/out/ILS`);
    expect(rpc.calls.filter((c) => c.name === "cash_month_lines")).toHaveLength(2);
  });

  it("a past month with exactly 20 lines a side has no more row", async () => {
    readLines({ in: 20, out: 20 });
    renderWithProviders(<Routes><Route path="/" element={<HomeScreen />} /></Routes>, { route: `/?month=${month(1)}` });
    await waitFor(() => { expect(rpc.calls.filter((c) => c.name === "cash_month_lines")).toHaveLength(2); });
    await screen.findAllByText("Example Supplier");
    expect(screen.queryByRole("link", { name: /^כל התנועות ב/ })).not.toBeInTheDocument();
  });
});
