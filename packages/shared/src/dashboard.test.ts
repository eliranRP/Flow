import { describe, expect, expectTypeOf, it } from "vitest";
import {
  categoryRowSchema,
  dashboardSchema,
  mercuryStatusSchema,
  type MercuryStatus,
  projectDetailSchema,
  projectGroupDetailSchema,
  reviewRowSchema,
  transactionDetailSchema,
} from "./dashboard";
import type { Database } from "./database.types.ts";

const project = {
  id: "p",
  name: "בית הספר אלון",
  status: "active",
  state_label: null,
  budget_agorot: null,
  income_agorot: 0,
  direct_agorot: 0,
  shared_agorot: 0,
  profit_agorot: 0,
  transactions: [],
};

describe("projectDetailSchema", () => {
  it("parses a category line with only its amount: the lean answer leaves out has_shared_share (FLOW-1193)", () => {
    const parsed = projectDetailSchema.parse({
      ...project,
      categories: [{ id: "c", name: "מלט", amount_agorot: 100 }],
    });
    expect(parsed?.categories[0]).toEqual({ id: "c", name: "מלט", amount_agorot: 100n });
  });

  it("parses the loans' four category ids (null when unset) and leaves them undefined on an answer from before FLOW-1240", () => {
    const loan = { id: "l", name: "הלוואת דוגמה", currency: "USD", balance_minor: 100 };
    const parsed = projectDetailSchema.parse({
      ...project,
      categories: [],
      loans: [
        { ...loan, interest_category_id: "c1", escrow_category_id: null, principal_category_id: null, fees_category_id: "c4" },
        loan,
      ],
    });
    expect(parsed?.loans?.[0]).toMatchObject({ interest_category_id: "c1", escrow_category_id: null, principal_category_id: null, fees_category_id: "c4" });
    expect(parsed?.loans?.[1]?.interest_category_id).toBeUndefined();
  });

  it("keeps group_id null for an ungrouped project, and reads one saved before the key as undefined (FLOW-1243)", () => {
    const base = { ...project, categories: [] };
    expect(projectDetailSchema.parse({ ...base, group_id: null })?.group_id).toBeNull();
    expect(projectDetailSchema.parse({ ...base, group_id: "g" })?.group_id).toBe("g");
    expect(projectDetailSchema.parse(base)?.group_id).toBeUndefined();
  });

  it("parses excluded_categories_by_currency when present", () => {
    const parsed = projectDetailSchema.parse({
      ...project,
      categories: [],
      excluded_categories_by_currency: [{
        currency: "USD",
        id: "c",
        name: "Loan principal",
        amount_minor: 1000,
      }],
    });
    expect(parsed?.excluded_categories_by_currency?.[0]?.amount_minor).toBe(1000n);
  });

  it("parses an answer with no lines (get_project p_lines false) and one saved with them (FLOW-1171)", () => {
    const { transactions: _lines, ...withoutLines } = project;
    const lean = projectDetailSchema.parse({ ...withoutLines, categories: [] });
    expect(lean?.transactions).toBeUndefined();
    expect(lean?.category_rollups).toBeUndefined();
    expect(lean?.pending_agorot).toBeUndefined();
    const saved = projectDetailSchema.parse({
      ...project,
      categories: [],
      transactions: [{ id: "t", description: "מלט", doc_date: "2026-06-10", amount_net: -100, direction: "expense", category: null }],
    });
    expect(saved?.transactions).toHaveLength(1);
  });

  it("parses the investment with its rehab categories (the lines form) and without them (the lean read, FLOW-1205)", () => {
    const investment = {
      currency: "USD", purchase_minor: null, arv_minor: null, value_minor: null, value_date: null, rehab_minor: 5_000,
      rehab_other_currencies: [], loan_balance_minor: 0, loan_balance_other_currencies: [], forced_equity_minor: null, current_equity_minor: null,
    };
    const lean = projectDetailSchema.parse({ ...project, categories: [], investment });
    expect(lean?.investment?.rehab_by_category).toBeUndefined();
    const withLines = projectDetailSchema.parse({
      ...project,
      categories: [],
      investment: { ...investment, rehab_by_category: [{ category_id: "c1", name: "חומרים", hidden: false, amount_minor: 5_000 }] },
    });
    expect(withLines?.investment?.rehab_by_category).toEqual([{ category_id: "c1", name: "חומרים", amount_minor: 5_000n }]);
  });

  it("parses the project's loans with a bigint balance, and a payload without them", () => {
    const parsed = projectDetailSchema.parse({
      ...project,
      categories: [],
      loans: [{ id: "l", name: "הלוואת דוגמה", currency: "USD", balance_minor: "12345" }],
    });
    expect(parsed?.loans?.[0]?.balance_minor).toBe(12345n);
    expect(projectDetailSchema.parse({ ...project, categories: [] })?.loans).toBeUndefined();
  });
});

describe("categoryRowSchema", () => {
  it("accepts excluded_from_pnl when present", () => {
    const row = categoryRowSchema.parse({
      id: "c",
      name: "Materials",
      kind: "expense",
      hidden: false,
      is_default: false,
      excluded_from_pnl: true,
    });
    expect(row.excluded_from_pnl).toBe(true);
  });

  it("parses rows from before the flag existed", () => {
    const row = categoryRowSchema.parse({
      id: "c",
      name: "Materials",
      kind: "expense",
      hidden: false,
      is_default: false,
    });
    expect(row.excluded_from_pnl).toBeUndefined();
  });
});

describe("dashboardSchema", () => {
  it("accepts optional excluded totals on the company payload", () => {
    const parsed = dashboardSchema.parse({
      company_id: "co",
      name: "Example Holdings LLC",
      vat_registered: true,
      basis: "cash",
      from: null,
      to: null,
      income_agorot: 0,
      direct_agorot: 0,
      shared_agorot: 0,
      overhead_agorot: 0,
      expense_agorot: 0,
      net_profit_agorot: 0,
      prev_income_agorot: null,
      prev_expense_agorot: null,
      prev_net_agorot: null,
      active_projects: 0,
      review_count: 0,
      projects: [],
      excluded_income_agorot: 100,
      excluded_expense_agorot: 50,
      by_currency: [{
        currency: "ILS",
        income_minor: 0,
        direct_minor: 0,
        shared_minor: 0,
        overhead_minor: 0,
        expense_minor: 0,
        net_profit_minor: 0,
        excluded_income_minor: 100,
        excluded_expense_minor: 50,
        excluded_count: 2,
        count: 0,
      }],
    });
    expect(parsed.excluded_income_agorot).toBe(100n);
  });
});

describe("reviewRowSchema (FLOW-305)", () => {
  const row = {
    id: "r",
    transaction_id: "t",
    description: "חשמל השרון",
    doc_date: "2026-10-05",
    amount_net: -120050,
    direction: "expense",
    reason: "missing_project",
    project_id: null,
    category_id: null,
    supplier_name: null,
  };

  it("keeps source", () => {
    const parsed = reviewRowSchema.parse({ ...row, source: "mercury" });
    expect(parsed.source).toBe("mercury");
  });

  it("parses an older payload without the fields", () => {
    const parsed = reviewRowSchema.parse(row);
    expect(parsed.source).toBeUndefined();
  });

  it("drops an unknown value instead of failing the whole list", () => {
    const parsed = reviewRowSchema.parse({ ...row, source: "hapoalim" });
    expect(parsed.source).toBeUndefined();
  });
});

describe("reviewRowSchema receipts (FLOW-309)", () => {
  const row = {
    id: "r",
    transaction_id: "t",
    description: "לקוח לדוגמה",
    doc_date: "2026-10-05",
    amount_net: 1200000,
    direction: "income",
    reason: "missing_project",
    project_id: null,
    category_id: null,
    supplier_name: null,
  };

  it("reads the paired receipts with bigint agorot", () => {
    const parsed = reviewRowSchema.parse({
      ...row,
      receipts: [{ transaction_id: "rc", doc_date: "2026-10-12", amount_gross: "1416000", currency: "ILS" }],
      paid: true,
      paid_on: "2026-10-12",
    });
    expect(parsed.receipts?.[0]?.amount_gross).toBe(1416000n);
    expect(parsed.paid).toBe(true);
    // list_review's jsonb sends bigint agorot as a JSON number.
    const fromSql = reviewRowSchema.parse({ ...row, receipts: [{ transaction_id: "rc", doc_date: "2026-10-12", amount_gross: 1416000, currency: "ILS" }] });
    expect(fromSql.receipts?.[0]?.amount_gross).toBe(1416000n);
    expect(parsed.paid_on).toBe("2026-10-12");
  });

  it("parses a payload from before the pairing server", () => {
    const parsed = reviewRowSchema.parse(row);
    expect(parsed.receipts).toBeUndefined();
    expect(parsed.paid).toBeUndefined();
    expect(parsed.paid_on).toBeUndefined();
  });

  it("drops a malformed receipt list instead of failing the whole queue", () => {
    const parsed = reviewRowSchema.parse({ ...row, receipts: [{ doc_date: 5 }], paid: "yes", paid_on: null });
    expect(parsed.receipts).toBeUndefined();
    expect(parsed.paid).toBeUndefined();
    expect(parsed.paid_on).toBeNull();
  });
});

describe("project groups (FLOW-406)", () => {
  const row = { ...project, profit_before_shared_agorot: 0, group_id: "g" };
  const group = {
    id: "g",
    name: "צפון",
    sort_order: 1,
    project_count: 1,
    income_agorot: 100,
    direct_agorot: 40,
    shared_agorot: 0,
    profit_before_shared_agorot: 60,
    profit_agorot: "60",
    by_currency: [{ currency: "ILS", income_minor: 100, direct_minor: 40, shared_minor: 0, profit_minor: 60 }],
  };
  const dashboard = {
    company_id: "c",
    name: "דוגמה",
    vat_registered: true,
    basis: "cash",
    from: null,
    to: null,
    income_agorot: 100,
    direct_agorot: 40,
    shared_agorot: 0,
    overhead_agorot: 0,
    expense_agorot: 40,
    net_profit_agorot: 60,
    prev_income_agorot: null,
    prev_expense_agorot: null,
    prev_net_agorot: null,
    active_projects: 1,
    review_count: 0,
  };

  it("reads groups[] with bigint agorot and each project's group_id", () => {
    const parsed = dashboardSchema.parse({ ...dashboard, projects: [row], groups: [group] });
    expect(parsed.groups?.[0]?.profit_agorot).toBe(60n);
    expect(parsed.groups?.[0]?.by_currency[0]?.profit_minor).toBe(60n);
    expect(parsed.projects[0]?.group_id).toBe("g");
  });

  it("parses a payload from before groups", () => {
    const parsed = dashboardSchema.parse({ ...dashboard, projects: [{ ...row, group_id: undefined }] });
    expect(parsed.groups).toBeUndefined();
    expect(parsed.projects[0]?.group_id).toBeUndefined();
  });

  it("reads has_open_imported_invoices when set, and leaves it undefined when absent or not a boolean (FLOW-1392)", () => {
    expect(dashboardSchema.parse({ ...dashboard, projects: [], has_open_imported_invoices: true }).has_open_imported_invoices).toBe(true);
    expect(dashboardSchema.parse({ ...dashboard, projects: [] }).has_open_imported_invoices).toBeUndefined();
    expect(dashboardSchema.parse({ ...dashboard, projects: [], has_open_imported_invoices: "yes" }).has_open_imported_invoices).toBeUndefined();
  });

  it("reads one group with its projects", () => {
    const parsed = projectGroupDetailSchema.parse({ ...group, basis: "cash", from: null, to: null, projects: [row] });
    expect(parsed.projects[0]?.id).toBe("p");
    expect(parsed.income_agorot).toBe(100n);
  });
});

// FLOW-508: the Mercury status schema is written by hand; it must keep the view's columns.
type ConnectorStatusRow = Database["public"]["Views"]["connector_connection_status"]["Row"];

describe("mercuryStatusSchema", () => {
  it("has exactly the columns of connector_connection_status", () => {
    expectTypeOf<keyof MercuryStatus>().toEqualTypeOf<keyof ConnectorStatusRow>();
    const row: Record<keyof ConnectorStatusRow, null> = {
      account_labels: null,
      company_id: null,
      connected: null,
      import_from: null,
      last_error: null,
      last_sync_at: null,
      next_attempt_at: null,
      provider: null,
      skip_count: null,
      syncing: null,
      slot: null,
      org_label: null,
      accounts_chosen: null,
      sync_account_ids: null,
      skip_account_ids: null,
    };
    expect(Object.keys(mercuryStatusSchema.shape).sort()).toEqual(Object.keys(row).sort());
  });

  it("names Mercury as the only provider (SUMIT is gone, FLOW-1384)", () => {
    expect(mercuryStatusSchema.shape.provider.safeParse("mercury").success).toBe(true);
    expect(mercuryStatusSchema.shape.provider.safeParse("sumit").success).toBe(false);
  });
});

describe("transactionDetailSchema line_split (FLOW-1377)", () => {
  const line = {
    id: "t1",
    description: "Rent deposit",
    direction: "income",
    doc_date: "2026-06-27",
    amount_gross: 50000,
    amount_net: 50000,
    vat_amount: 0,
    vat_status: "source",
    source: "manual",
    project_name: null,
    category_name: null,
    supplier_name: null,
    customer_name: null,
  };

  it("is missing for a line with no split parts", () => {
    expect(transactionDetailSchema.parse(line)?.line_split).toBeUndefined();
  });

  it("carries a split line's parts and whether they add up", () => {
    const parsed = transactionDetailSchema.parse({
      ...line,
      line_split: { parts: [{ category_id: "c1", amount_minor: 10000 }, { category_id: "c1", amount_minor: 40000, rest: true }], parts_match: true },
    });
    expect(parsed?.line_split?.parts).toHaveLength(2);
    expect(parsed?.line_split?.parts_match).toBe(true);
  });

  it("reads an unreadable line_split as null (unknown), and keeps the rest of the line", () => {
    const parsed = transactionDetailSchema.parse({ ...line, line_split: { parts: "nope" } });
    expect(parsed?.line_split).toBeNull();
    expect(parsed?.description).toBe("Rent deposit");
  });
});
