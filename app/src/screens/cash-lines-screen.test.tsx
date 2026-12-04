import { QueryClient } from "@tanstack/react-query";
import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { Route, Routes } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { shiftMonthKey } from "../period";
import { renderWithProviders } from "../test-render";
import { israelToday } from "../ui/date-math";
import { CashLinesScreen } from "./cash-lines-screen";

const rpc = vi.hoisted(() => ({
  calls: [] as Array<{ name: string; args: unknown }>,
  impl: (_name: string, _args?: unknown): Promise<{ data: unknown; error: { message: string } | null }> =>
    Promise.resolve({ data: null, error: null }),
}));

vi.mock("../lib/supabase", () => ({
  getSupabase: () => ({
    rpc: (name: string, args?: unknown) => {
      rpc.calls.push({ name, args });
      return rpc.impl(name, args);
    },
  }),
}));

const current = israelToday().slice(0, 7);
const earlier = shiftMonthKey(current, -1);

function currencyRow(currency: string, inMinor: number, outMinor: number, profit: number) {
  return {
    currency,
    in_minor: inMinor,
    out_minor: outMinor,
    net_minor: inMinor - outMinor,
    profit_minor: profit,
    excluded_count: 0,
    excluded_in_minor: 0,
    excluded_out_minor: 0,
  };
}

// Invented figures only.
const months = {
  basis: "paid",
  base_currency: "ILS",
  months: [
    { month: `${current}-01`, by_currency: [currencyRow("ILS", 1_800_000, 1_480_000, 560_000)] },
    { month: `${earlier}-01`, by_currency: [currencyRow("ILS", 100_000, 215_000, -40_000), currencyRow("USD", 0, 30_000, 0)] },
  ],
};

const lines = {
  rows: [
    {
      transaction_id: "t1",
      part: "principal",
      description: "תשלום הלוואה",
      supplier_name: "בנק לדוגמה",
      project_name: "בית לדוגמה",
      category_name: "קרן הלוואה",
      doc_date: `${earlier}-02`,
      cash_month_date: `${earlier}-03`,
      currency: "ILS",
      amount_minor: 120_000,
      side: "out",
      shared: false,
      source: "mercury",
      kept_out: false,
    },
  ],
  has_more: false,
};

// FLOW-1157: the project's row of the month, as projects_cash_month answers for one project.
const projectsMonth = {
  base_currency: "ILS",
  projects: [{
    id: "p1", name: "בית לדוגמה", type: null, status: "active", is_overhead: false, created_at: `${earlier}-01T00:00:00Z`,
    finished_on: null, budget_minor: null, spent_minor: 0, cash: [], profit_all_minor: 0, first_month: null,
  }],
  unassigned: { count: 0, cash: [] },
};

function wrap(path: string) {
  return renderWithProviders(
    <Routes>
      <Route path="/cash/:month/:side/:currency" element={<CashLinesScreen />} />
      <Route path="/" element={<p>בית</p>} />
      <Route path="/projects/:projectId" element={<p>דף הפרויקט</p>} />
    </Routes>,
    { route: path },
  );
}

beforeEach(() => {
  rpc.calls = [];
  rpc.impl = (name) => {
    if (name === "cash_months") return Promise.resolve({ data: months, error: null });
    if (name === "cash_month_lines") return Promise.resolve({ data: lines, error: null });
    return Promise.resolve({ data: null, error: null });
  };
});

// FLOW-1111: a project page's נכנס and יצא open its own lines, with its month's figures.
describe("Cash lines of one project", () => {
  beforeEach(() => {
    rpc.impl = (name) => {
      if (name === "project_cash_months") return Promise.resolve({ data: months, error: null });
      if (name === "project_cash_month_lines") return Promise.resolve({ data: lines, error: null });
      return Promise.resolve({ data: null, error: null });
    };
  });

  it("reads the project's lines and month, keeps the project on a side switch, and goes Back to its page", async () => {
    wrap(`/cash/${earlier}/out/ILS?project=p1`);
    expect(await screen.findByText("בנק לדוגמה")).toBeInTheDocument();
    expect(rpc.calls.find((c) => c.name === "project_cash_month_lines")?.args).toMatchObject({ p_project: "p1", p_month: `${earlier}-01`, p_side: "out" });
    expect(rpc.calls.some((c) => c.name === "project_cash_months")).toBe(true);
    expect(rpc.calls.some((c) => c.name === "cash_month_lines" || c.name === "cash_months")).toBe(false);
    // The rows need not name the project.
    expect(screen.queryByText(/בית לדוגמה/)).toBeNull();
    fireEvent.click(screen.getByRole("tab", { name: "נכנס" }));
    await waitFor(() => {
      expect(rpc.calls.some((c) => c.name === "project_cash_month_lines" && (c.args as { p_side: string }).p_side === "in")).toBe(true);
    });
    fireEvent.click(screen.getAllByRole("button", { name: /חזרה|חזור|back/i })[0] as HTMLElement);
    expect(await screen.findByText("דף הפרויקט")).toBeInTheDocument();
  });

  it("FLOW-1157: on a cold open, with no name in the cache, reads the project's row of the month for its name", async () => {
    rpc.impl = (name) => {
      if (name === "project_cash_months") return Promise.resolve({ data: months, error: null });
      if (name === "project_cash_month_lines") return Promise.resolve({ data: lines, error: null });
      if (name === "projects_cash_month") return Promise.resolve({ data: projectsMonth, error: null });
      return Promise.resolve({ data: null, error: null });
    };
    const { container } = wrap(`/cash/${earlier}/out/ILS?project=p1`);
    expect(await screen.findByText(/^בית לדוגמה • /u)).toBeInTheDocument();
    expect(rpc.calls.find((c) => c.name === "projects_cash_month")?.args).toMatchObject({ p_month: `${earlier}-01`, p_project: "p1" });
    expect(container.querySelector(".ui-lines-sub-name")).toBeNull();
    expect(screen.getAllByRole("button", { name: /בית לדוגמה/ }).length).toBeGreaterThan(0);
  });
});

describe("Cash lines", () => {
  it("asks for the month, side and currency, and lists the lines with no minus under יצא", async () => {
    wrap(`/cash/${earlier}/out/ILS`);
    expect(await screen.findByText("בנק לדוגמה")).toBeInTheDocument();
    expect(rpc.calls.find((c) => c.name === "cash_month_lines")?.args).toMatchObject({
      p_month: `${earlier}-01`,
      p_side: "out",
      p_currency: "ILS",
      p_offset: 0,
    });
    // FLOW-1415: one title; the segment names the direction.
    expect(screen.getByRole("heading", { name: "תנועות" })).toBeInTheDocument();
    expect(screen.getAllByRole("tab", { name: "יצא" })[0]).toHaveAttribute("aria-selected", "true");
    expect(screen.queryByText(/^−₪1,200/)).toBeNull();
    expect(screen.getByRole("link", { name: /בנק לדוגמה/ })).toHaveAttribute("href", "/transactions/t1");
  });

  it("goes Back to Home on an earlier month", async () => {
    wrap(`/cash/${earlier}/out/ILS`);
    await screen.findByText("בנק לדוגמה");
    fireEvent.click(screen.getByRole("button", { name: /חזרה|חזור|back/i }));
    expect(await screen.findByText("בית")).toBeInTheDocument();
  });

  it("switches currency in place", async () => {
    wrap(`/cash/${earlier}/out/ILS`);
    await screen.findByText("בנק לדוגמה");
    fireEvent.click(screen.getByRole("radio", { name: "USD" }));
    await waitFor(() => {
      expect(rpc.calls.some((c) => c.name === "cash_month_lines" && (c.args as { p_currency: string }).p_currency === "USD")).toBe(true);
    });
  });

  it("loads every page before it shows the totals and the groups (FLOW-366)", async () => {
    const page = (id: string) => ({ ...lines.rows[0], transaction_id: id, description: id, supplier_name: id });
    rpc.impl = (name, args) => {
      if (name === "cash_months") return Promise.resolve({ data: months, error: null });
      if (name === "cash_month_lines") {
        const offset = (args as { p_offset: number }).p_offset;
        return Promise.resolve({
          data: offset === 0 ? { rows: [page("t-first")], has_more: true } : { rows: [page("t-second")], has_more: false },
          error: null,
        });
      }
      return Promise.resolve({ data: null, error: null });
    };
    wrap(`/cash/${earlier}/out/ILS`);
    expect(await screen.findByText("t-second")).toBeInTheDocument();
    expect(rpc.calls.filter((c) => c.name === "cash_month_lines").map((c) => (c.args as { p_offset: number }).p_offset)).toEqual([0, 200]);
    expect(rpc.calls.find((c) => c.name === "cash_month_lines")?.args).toMatchObject({ p_limit: 200 });
    expect(screen.queryByRole("button", { name: "עוד תנועות" })).toBeNull();
  });

  it("FLOW-1191: opened from Home, paints Home's cached first 20 lines at once, before the 200-line read answers", async () => {
    let answer: (value: { data: unknown; error: null }) => void = () => undefined;
    rpc.impl = (name) => {
      if (name === "cash_months") return Promise.resolve({ data: months, error: null });
      if (name === "cash_month_lines") return new Promise((resolve) => { answer = resolve; });
      return Promise.resolve({ data: null, error: null });
    };
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    // Home's key (FLOW-1362): the same month and side, the books currency as null, with the page size 20 at its end.
    client.setQueryData(["breakdown-lines", "cash", "off", earlier, "out", null, null, 20], { pages: [{ rows: [{ ...lines.rows[0], amount_minor: 120_000n }], has_more: true }], pageParams: [0] });
    renderWithProviders(
      <Routes><Route path="/cash/:month/:side/:currency" element={<CashLinesScreen />} /></Routes>,
      { route: `/cash/${earlier}/out/ILS`, client },
    );
    expect(await screen.findByText("בנק לדוגמה")).toBeInTheDocument();
    // The 200 read is the only request; the placeholder page is not continued from.
    await waitFor(() => { expect(rpc.calls.filter((c) => c.name === "cash_month_lines")).toHaveLength(1); });
    expect(rpc.calls.find((c) => c.name === "cash_month_lines")?.args).toMatchObject({ p_limit: 200, p_offset: 0 });
    answer({ data: { rows: [{ ...lines.rows[0], supplier_name: "ספק מלא" }], has_more: false }, error: null });
    expect(await screen.findByText("ספק מלא")).toBeInTheDocument();
    expect(screen.queryByText("בנק לדוגמה")).toBeNull();
  });

  it("FLOW-1191: Home's cached page counts as complete only once the 200-line read answers", async () => {
    let answer: (value: { data: unknown; error: null }) => void = () => undefined;
    rpc.impl = (name) => {
      if (name === "cash_months") return Promise.resolve({ data: months, error: null });
      if (name === "cash_month_lines") return new Promise((resolve) => { answer = resolve; });
      return Promise.resolve({ data: null, error: null });
    };
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    // Home's page says it has no more, but it is a placeholder: the count waits for the real read.
    client.setQueryData(["breakdown-lines", "cash", "off", earlier, "out", null, null, 20], { pages: [{ rows: [{ ...lines.rows[0], amount_minor: 120_000n }], has_more: false }], pageParams: [0] });
    renderWithProviders(
      <Routes><Route path="/cash/:month/:side/:currency" element={<CashLinesScreen />} /></Routes>,
      { route: `/cash/${earlier}/out/ILS`, client },
    );
    expect(await screen.findByText("בנק לדוגמה")).toBeInTheDocument();
    expect(screen.queryByText(/תנועה אחת/)).toBeNull();
    answer({ data: { rows: [lines.rows[0]], has_more: false }, error: null });
    expect(await screen.findByText(/תנועה אחת/)).toBeInTheDocument();
  });

  it("flips the side in place and keeps the order chip", async () => {
    wrap(`/cash/${earlier}/out/ILS?order=amount`);
    await screen.findByText("בנק לדוגמה");
    // FLOW-965: the side switch is a tab list (two views of the month), the grouping one link that opens a sheet.
    expect(screen.getAllByRole("tablist", { name: "כיוון" }).length).toBeGreaterThan(0);
    fireEvent.click(screen.getAllByRole("tab", { name: "נכנס" })[0] as HTMLElement);
    await waitFor(() => {
      expect(rpc.calls.some((c) => c.name === "cash_month_lines" && (c.args as { p_side: string }).p_side === "in")).toBe(true);
    });
  });

  it("FLOW-1415: one link names the grouping and opens a radio sheet; a pick groups the lines and closes it", async () => {
    wrap(`/cash/${earlier}/out/ILS`);
    await screen.findByText("בנק לדוגמה");
    // No row of chips: the one control is the link.
    expect(screen.queryByRole("radiogroup", { name: "סדר" })).toBeNull();
    const link = screen.getByRole("button", { name: "לפי תאריך" });
    expect(link).toHaveAttribute("aria-haspopup", "dialog");
    fireEvent.click(link);
    const sheet = await screen.findByRole("radiogroup", { name: "קיבוץ" });
    for (const name of ["תאריך", "פרויקט", "קטגוריה", "ספק", "סכום"]) expect(within(sheet).getByRole("radio", { name })).toBeInTheDocument();
    expect(within(sheet).getByRole("radio", { name: "תאריך" })).toHaveAttribute("aria-checked", "true");
    fireEvent.click(within(sheet).getByRole("radio", { name: "פרויקט" }));
    expect(await screen.findByRole("heading", { name: "בית לדוגמה" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "לפי פרויקט" })).toBeInTheDocument();
    await waitFor(() => { expect(screen.queryByRole("radiogroup", { name: "קיבוץ" })).toBeNull(); });
  });
});

describe("Cash lines profit leaves out (FLOW-418)", () => {
  it("reads the not_in_profit side, shows net less profit, and gives money out its minus", async () => {
    const capital = { ...lines.rows[0], transaction_id: "t2", part: null, supplier_name: "שותף לדוגמה", category_name: "השקעת בעלים", amount_minor: 45_000, side: "in" };
    rpc.impl = (name) => {
      if (name === "cash_months") return Promise.resolve({ data: months, error: null });
      if (name === "cash_month_lines") return Promise.resolve({ data: { rows: [lines.rows[0], capital], has_more: false }, error: null });
      return Promise.resolve({ data: null, error: null });
    };
    wrap(`/cash/${earlier}/kept/ILS`);
    expect(await screen.findByText("בנק לדוגמה")).toBeInTheDocument();
    expect(rpc.calls.find((c) => c.name === "cash_month_lines")?.args).toMatchObject({ p_side: "not_in_profit", p_currency: "ILS" });
    expect(screen.getByRole("heading", { name: "לא נספר ברווח" })).toBeInTheDocument();
    // Net −₪1,150 less profit −₪400; the month sends no categories, so all of it is the rest.
    expect(document.querySelector(".ui-breakdown-total")?.textContent).toMatch(/^−₪750$/);
    expect(screen.getByText(/מזה −₪750 מע״מ והפרשים/)).toBeInTheDocument();
    expect(screen.getByText("−₪1,200")).toBeInTheDocument();
    expect(screen.getByText("+₪450")).toHaveClass("ui-income");
  });
});

/** The sum a group head shows (the row amounts repeat the figure, so the head is read on its own). */
function groupSum(title: string) {
  const region = screen.getByRole("region", { name: title });
  return region.querySelector(".ui-lines-group-sum")?.textContent ?? null;
}

describe("Cash lines groups", () => {
  // Invented rows: two projects on one side, the larger total first.
  const group = (id: string, project: string, side: "in" | "out", amount: number) => ({
    ...lines.rows[0],
    transaction_id: id,
    supplier_name: id,
    project_name: project,
    side,
    amount_minor: amount,
  });

  it("sums each project group, plus on money in and none under יצא, largest group first (decision 0181)", async () => {
    const inRows = [group("i1", "בית צפון", "in", 300_000), group("i2", "בית צפון", "in", 50_000), group("i3", "בית דרום", "in", 120_000)];
    rpc.impl = (name) => {
      if (name === "cash_months") return Promise.resolve({ data: months, error: null });
      if (name === "cash_month_lines") return Promise.resolve({ data: { rows: inRows, has_more: false }, error: null });
      return Promise.resolve({ data: null, error: null });
    };
    wrap(`/cash/${earlier}/in/ILS?order=project`);
    await screen.findByText("i1");
    const headings = screen.getAllByRole("region").map((region) => region.getAttribute("aria-label"));
    expect(headings).toEqual(["בית צפון", "בית דרום"]);
    expect(groupSum("בית צפון")).toBe("+₪3,500");
    expect(groupSum("בית דרום")).toBe("+₪1,200");
  });

  it("orders by recurring or one-off once every line carries FLOW-1035's flag, and hides the chip while it is undefined", async () => {
    const flagged = [{ ...group("r1", "בית צפון", "out", 80_000), recurring: true }, { ...group("o1", "בית דרום", "out", 20_000), recurring: false }];
    rpc.impl = (name) => {
      if (name === "cash_months") return Promise.resolve({ data: months, error: null });
      if (name === "cash_month_lines") return Promise.resolve({ data: { rows: flagged, has_more: false }, error: null });
      return Promise.resolve({ data: null, error: null });
    };
    wrap(`/cash/${earlier}/out/ILS?order=recurring`);
    await screen.findByText("r1");
    expect(screen.getAllByRole("region").map((region) => region.getAttribute("aria-label"))).toEqual(["קבועים", "חד-פעמי"]);
    // The link says the order; its sheet offers it.
    fireEvent.click(screen.getByRole("button", { name: "קבוע / חד-פעמי" }));
    expect(within(await screen.findByRole("radiogroup", { name: "קיבוץ" })).getByRole("radio", { name: "קבוע / חד-פעמי" })).toHaveAttribute("aria-checked", "true");
  });

  it("without the flag, has no recurring chip and orders ?order=recurring by date", async () => {
    const plain = [group("o1", "בית צפון", "out", 80_000)];
    rpc.impl = (name) => {
      if (name === "cash_months") return Promise.resolve({ data: months, error: null });
      if (name === "cash_month_lines") return Promise.resolve({ data: { rows: plain, has_more: false }, error: null });
      return Promise.resolve({ data: null, error: null });
    };
    wrap(`/cash/${earlier}/out/ILS?order=recurring`);
    await screen.findByText("o1");
    expect(screen.getAllByRole("region").map((region) => region.getAttribute("aria-label"))).not.toContain("קבועים");
    fireEvent.click(screen.getByRole("button", { name: "לפי תאריך" }));
    expect(within(await screen.findByRole("radiogroup", { name: "קיבוץ" })).queryByRole("radio", { name: "קבוע / חד-פעמי" })).toBeNull();
  });

  it("shows the group sum on יצא with no sign, and orders the groups by their totals", async () => {
    const outRows = [group("o1", "בית צפון", "out", 80_000), group("o2", "בית דרום", "out", 200_000)];
    rpc.impl = (name) => {
      if (name === "cash_months") return Promise.resolve({ data: months, error: null });
      if (name === "cash_month_lines") return Promise.resolve({ data: { rows: outRows, has_more: false }, error: null });
      return Promise.resolve({ data: null, error: null });
    };
    wrap(`/cash/${earlier}/out/ILS?order=project`);
    await screen.findByText("o1");
    const headings = screen.getAllByRole("region").map((region) => region.getAttribute("aria-label"));
    expect(headings).toEqual(["בית דרום", "בית צפון"]);
    expect(groupSum("בית דרום")).toBe("₪2,000");
  });

  it("FLOW-1415: groups by supplier", async () => {
    const two = [group("s1", "בית צפון", "out", 80_000), group("s2", "בית דרום", "out", 200_000)];
    rpc.impl = (name) => {
      if (name === "cash_months") return Promise.resolve({ data: months, error: null });
      if (name === "cash_month_lines") return Promise.resolve({ data: { rows: two, has_more: false }, error: null });
      return Promise.resolve({ data: null, error: null });
    };
    wrap(`/cash/${earlier}/out/ILS?order=supplier`);
    await screen.findByRole("region", { name: "s1" });
    expect(screen.getByRole("button", { name: "לפי ספק" })).toBeInTheDocument();
    expect(screen.getAllByRole("region").map((region) => region.getAttribute("aria-label"))).toEqual(["s2", "s1"]);
  });
});

