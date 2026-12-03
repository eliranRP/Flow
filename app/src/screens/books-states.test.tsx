import { act, cleanup, fireEvent, screen, waitFor } from "@testing-library/react";
import type { Session } from "@supabase/supabase-js";
import { QueryClient } from "@tanstack/react-query";
import { IDBFactory } from "fake-indexeddb";
import { Route, Routes } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AuthProvider } from "../auth";
import { demoProject } from "../demo/model";
import { resetShownCompanyForTests, setShownCompany } from "../lib/company-header";
import { flushKeptReads, keepReadsOf, resetKeptReadsForTests, restoreKeptReads } from "../kept-reads";
import { idbKeptStore } from "../kept-store";
import { renderWithProviders } from "../test-render";
import { BusinessScreen } from "./business-screen";
import { CategoriesScreen, ProjectDetailScreen, ProjectsScreen, ChangeForm, ReviewScreen, SettingsScreen, TransactionScreen, UnpaidScreen } from "./flow-screens";
import { LineSplitScreen } from "./line-split";
import { HomeScreen } from "./HomeScreen";
import { reviewPage } from "./review-page-test-support";
import { israelToday } from "../ui/date-math";

const rpc = vi.hoisted(() => ({
  handlers: [] as Array<(event: string, session: Session | null) => void>,
  impl: (_name: string, _args?: unknown): Promise<{ data: unknown; error: { message: string; code?: string } | null }> =>
    Promise.resolve({ data: null, error: { message: "db down" } }),
}));

vi.mock("../lib/supabase", () => ({
  getSupabase: () => ({
    auth: {
      onAuthStateChange: (callback: (event: string, session: Session | null) => void) => {
        rpc.handlers.push(callback);
        return { data: { subscription: { unsubscribe: () => undefined } } };
      },
      getSession: () => Promise.resolve({ data: { session } }),
      signOut: () => Promise.resolve({ error: null }),
    },
    rpc: (name: string, args?: unknown) => rpc.impl(name, args),
  }),
}));

const session = {
  access_token: "test",
  refresh_token: "test",
  expires_in: 3600,
  token_type: "bearer",
  user: {
    id: "11111111-1111-1111-1111-111111111111",
    aud: "authenticated",
    app_metadata: {},
    user_metadata: { full_name: "דנה" },
    created_at: "2026-09-27T00:00:00Z",
    email: "dana@example.com",
  },
} satisfies Session;

const emptyDashboard = {
  company_id: "c",
  name: "אלפא",
  vat_registered: true,
  basis: "invoiced",
  from: "2026-09-01",
  to: "2026-09-28",
  income_agorot: 100,
  direct_agorot: 0,
  shared_agorot: 0,
  overhead_agorot: 0,
  expense_agorot: 0,
  net_profit_agorot: 100,
  prev_income_agorot: null,
  prev_expense_agorot: null,
  prev_net_agorot: null,
  active_projects: 0,
  review_count: 0,
  projects: [],
};

// Home's cash read (FLOW-413): one month with money in and out.
const cashMonths = {
  basis: "paid",
  base_currency: "ILS",
  months: [
    {
      month: `${israelToday().slice(0, 7)}-01`,
      by_currency: [
        { currency: "ILS", in_minor: 100, out_minor: 0, net_minor: 100, profit_minor: 100, excluded_count: 0, excluded_in_minor: 0, excluded_out_minor: 0 },
      ],
    },
  ],
};

function renderAt(path: string, client?: QueryClient) {
  return renderWithProviders(
    <AuthProvider>
      <Routes>
        <Route path="/" element={<HomeScreen />} />
        <Route path="/projects" element={<ProjectsScreen />} />
        <Route path="/projects/:projectId" element={<ProjectDetailScreen />} />
        <Route path="/review" element={<ReviewScreen />} />
        <Route path="/review/change" element={<ChangeForm />} />
        <Route path="/unpaid" element={<UnpaidScreen />} />
        <Route path="/settings" element={<SettingsScreen />} />
        <Route path="/settings/business" element={<BusinessScreen />} />
        <Route path="/settings/categories" element={<CategoriesScreen />} />
        <Route path="/transactions/:transactionId" element={<TransactionScreen />} />
        <Route path="/transactions/:transactionId/split-category" element={<LineSplitScreen />} />
      </Routes>
    </AuthProvider>,
    { route: path, ...(client == null ? {} : { client }) },
  );
  act(() => {
    for (const handler of rpc.handlers) handler("INITIAL_SESSION", session);
  });
}

beforeEach(() => {
  const factory = new IDBFactory();
  resetKeptReadsForTests(idbKeptStore(() => factory));
});

afterEach(() => {
  resetKeptReadsForTests();
  vi.restoreAllMocks();
  rpc.handlers.length = 0;
  rpc.impl = () => Promise.resolve({ data: null, error: { message: "db down" } });
});

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

describe("rejected reads", () => {
  it("does not call an empty projects list a successful empty state", async () => {
    renderAt("/projects");
    expect(await screen.findByRole("button", { name: "נסו שוב" })).toBeInTheDocument();
    expect(screen.queryByText("עוד אין פרויקטים")).not.toBeInTheDocument();
  });

  it("does not call a failed unpaid load all paid", async () => {
    renderAt("/unpaid");
    expect(await screen.findByRole("button", { name: "נסו שוב" })).toBeInTheDocument();
    expect(screen.queryByText("הכל שולם")).not.toBeInTheDocument();
  });

  it("does not call a failed project load not found", async () => {
    renderAt("/projects/abc");
    expect(await screen.findByRole("button", { name: "נסו שוב" })).toBeInTheDocument();
    expect(screen.queryByText("הפרויקט לא נמצא.")).not.toBeInTheDocument();
  });

  it("keeps a project read before on screen when its fresh read fails (FLOW-804)", async () => {
    setShownCompany(session.user.id, "cccccccc-cccc-4ccc-8ccc-cccccccccccc");
    const wire = JSON.parse(JSON.stringify(demoProject("herzl"), (_key, value: unknown) => (
      typeof value === "bigint" ? value.toString() : value
    ))) as unknown;
    rpc.impl = (name) => Promise.resolve(
      name === "get_project" ? { data: wire, error: null } : name === "project_cash_months" ? { data: cashMonths, error: null } : { data: null, error: { message: "db down" } },
    );
    const firstClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    keepReadsOf(firstClient);
    const first = renderAt("/projects/herzl", firstClient);
    expect(await screen.findByRole("heading", { level: 1, name: /שיפוץ הרצל 12/ })).toBeInTheDocument();
    await flushKeptReads();
    first.unmount();
    // The next open (a reload, a new session): the kept read is put back before the first frame, stale; the server is away.
    const next = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    await restoreKeptReads(next);
    const reads: string[] = [];
    rpc.impl = (name) => {
      reads.push(name);
      return Promise.resolve(name === "project_cash_months" ? { data: cashMonths, error: null } : { data: null, error: { message: "db down" } });
    };
    renderAt("/projects/herzl", next);
    expect(await screen.findByRole("heading", { level: 1, name: /שיפוץ הרצל 12/ })).toBeInTheDocument();
    await waitFor(() => { expect(reads).toContain("get_project"); });
    await act(async () => { await Promise.resolve(); });
    expect(screen.getByRole("heading", { level: 1, name: /שיפוץ הרצל 12/ })).toBeInTheDocument();
    // The page is the saved read, not the failed band. FLOW-1044: the month's lines, whose own reads failed here,
    // show their retry line under the band and keep the rest of the page.
    expect(screen.queryByRole("heading", { name: /לא נטען/ })).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "נסו שוב" }).closest(".ui-failure")).not.toBeNull();
    resetShownCompanyForTests();
  });

  it("reads a project's groups only when its ⋯ button is touched, not at the page's first paint (FLOW-804, FLOW-1230)", async () => {
    const wire = JSON.parse(JSON.stringify(demoProject("herzl"), (_key, value: unknown) => (
      typeof value === "bigint" ? value.toString() : value
    ))) as unknown;
    // The page's read and the lifetime read (beside it) are both get_project; both wait.
    const answers: Array<(value: { data: unknown; error: null }) => void> = [];
    const reads: string[] = [];
    rpc.impl = (name) => {
      reads.push(name);
      if (name === "get_project") return new Promise((resolve) => { answers.push(resolve); });
      if (name === "project_cash_months") return Promise.resolve({ data: cashMonths, error: null });
      return Promise.resolve({ data: [], error: null });
    };
    renderAt("/projects/herzl");
    await waitFor(() => { expect(reads).toContain("get_project"); });
    await act(async () => { await new Promise((resolve) => setTimeout(resolve, 50)); });
    expect(reads).not.toContain("list_project_groups");
    // What needs only the project id starts beside the page's read: the lifetime profit and the changed charges.
    expect(reads.filter((name) => name === "get_project")).toHaveLength(2);
    expect(reads).toContain("project_recurring_changes");
    await act(async () => { for (const answer of answers) answer({ data: wire, error: null }); await Promise.resolve(); });
    expect(await screen.findByRole("heading", { level: 1, name: /שיפוץ הרצל 12/ })).toBeInTheDocument();
    // FLOW-1230: only the edit sheet shows the groups, so the page's own reads go first and the groups wait for the button.
    await act(async () => { await new Promise((resolve) => setTimeout(resolve, 50)); });
    expect(reads).not.toContain("list_project_groups");
    fireEvent.pointerDown(screen.getByRole("button", { name: "עוד" }));
    await waitFor(() => { expect(reads).toContain("list_project_groups"); });
  });

  it("does not call a failed transaction load not found", async () => {
    renderAt("/transactions/abc");
    expect(await screen.findByRole("button", { name: "נסו שוב" })).toBeInTheDocument();
    expect(screen.queryByText("התנועה לא נמצאה.")).not.toBeInTheDocument();
  });

  it("does not call a failed review load an empty queue", async () => {
    renderAt("/review");
    expect(await screen.findByRole("button", { name: "נסו שוב" })).toBeInTheDocument();
    expect(screen.queryByText("הכל מאושר")).not.toBeInTheDocument();
  });

  it("does not call a failed categories load an empty list", async () => {
    renderAt("/settings/categories");
    expect(await screen.findByRole("button", { name: "נסו שוב" })).toBeInTheDocument();
    expect(screen.queryByText("אין עדיין קטגוריות")).not.toBeInTheDocument();
  });

  it("does not call a failed settings load a business with no company", async () => {
    renderAt("/settings");
    expect(await screen.findByRole("button", { name: "נסו שוב" })).toBeInTheDocument();
    expect(screen.queryByText("עדיין בלי עסק")).not.toBeInTheDocument();
  });

  it("keeps the company currency row static until the stored currency reads (FLOW-504)", async () => {
    const answers: Array<{ data: unknown; error: { message: string } | null }> = [
      { data: null, error: { message: "db down" } },
      { data: "usd", error: null },
      { data: "USD", error: null },
    ];
    let stored = answers[0];
    rpc.impl = (name) => {
      if (name === "get_dashboard") return Promise.resolve({ data: emptyDashboard, error: null });
      if (name === "mcp_company_loan_currency") return Promise.resolve(stored ?? { data: null, error: null });
      return Promise.resolve({ data: null, error: { message: "db down" } });
    };
    const currencyRow = () => screen.getByText("מטבע", { exact: true }).closest(".ui-row");
    // A failed read and an odd value both read as a failure, never as a shekel company.
    for (const answer of answers.slice(0, 2)) {
      stored = answer;
      renderAt("/settings/business");
      await waitFor(() => { expect(currencyRow()).toHaveTextContent("לא הצלחנו לטעון"); });
      expect(screen.queryByRole("button", { name: /^מטבע העסק/ })).not.toBeInTheDocument();
      cleanup();
      rpc.handlers.length = 0;
    }
    stored = answers[2];
    renderAt("/settings/business");
    expect(await screen.findByRole("button", { name: "מטבע העסק: $ דולר" })).toBeInTheDocument();
  });

  it("does not hide open invoices when only that query fails", async () => {
    rpc.impl = (name) => {
      // FLOW-1392: Home reads list_unpaid only for a company whose dashboard says it has open imported invoices.
      if (name === "get_dashboard") return Promise.resolve({ data: { ...emptyDashboard, has_open_imported_invoices: true }, error: null });
      if (name === "cash_months") return Promise.resolve({ data: cashMonths, error: null });
      // FLOW-1036: the month's activity reads its own; only the invoices fail here.
      if (name === "recurring_schedule") return Promise.resolve({ data: [], error: null });
      if (name === "cash_month_lines") return Promise.resolve({ data: { rows: [], has_more: false }, error: null });
      if (name === "get_home") {
        return Promise.resolve({
          data: { company_id: "c", name: "אלפא", net_profit_agorot: 100, is_demo: false },
          error: null,
        });
      }
      return Promise.resolve({ data: null, error: { message: "db down" } });
    };
    renderAt("/");
    expect(await screen.findByRole("button", { name: "נסו שוב" })).toBeInTheDocument();
    expect(screen.queryByText("הכל שולם")).not.toBeInTheDocument();
    expect(screen.getByText("נכנס")).toBeInTheDocument();
  });

  it("shows the split form error instead of an empty project list when projects fail", async () => {
    renderAt("/transactions/abc/split-category");
    expect(await screen.findByRole("button", { name: "נסו שוב" })).toBeInTheDocument();
    expect(screen.queryByText("אין פרויקטים לפיצול")).not.toBeInTheDocument();
  });
});

describe("rejected writes", () => {
  it("skips on the device only: no server write, and no skip error copy", async () => {
    const calls: string[] = [];
    rpc.impl = (name) => {
      calls.push(name);
      if (name === "list_review_page") {
        return Promise.resolve({
          data: reviewPage([
            {
              id: "r1",
              transaction_id: "t1",
              description: "מלט",
              doc_date: "2026-09-01",
              amount_net: -100,
              direction: "expense",
              reason: null,
              project_id: "p1",
              category_id: "c1",
              supplier_name: "מחסן",
            },
          ]),
          error: null,
        });
      }
      return Promise.resolve({ data: [], error: null });
    };
    renderAt("/review");
    fireEvent.click(await screen.findByRole("button", { name: "דלג" }));
    expect(screen.queryByText("לא הצלחנו לדלג.")).not.toBeInTheDocument();
    expect(calls).not.toContain("resolve_review");
  });

  it("approves a review item and undo calls reopen_review", async () => {
    const calls: string[] = [];
    const args: unknown[] = [];
    rpc.impl = (name, input) => {
      calls.push(name);
      args.push(input);
      if (name === "list_review_page") {
        return Promise.resolve({
          data: reviewPage([
            {
              id: "r1",
              transaction_id: "t1",
              description: "מלט",
              doc_date: "2026-09-01",
              doc_kind: "invoice",
              amount_net: -100,
              vat_agorot: 18,
              direction: "expense",
              reason: "suggested",
              project_id: "p1",
              category_id: "c1",
              project_name: "הרצל",
              category_name: "חומרים",
              confidence: 92,
              supplier_name: "מחסן",
              project_suggested: true,
              category_suggested: true,
              auto_approved_today: 0,
            },
          ]),
          error: null,
        });
      }
      return Promise.resolve({ data: null, error: null });
    };
    renderAt("/review");
    expect(await screen.findAllByText("הצעה")).toHaveLength(2);
    expect(screen.getByText("פרויקט")).toBeInTheDocument();
    expect(screen.getByText("הרצל")).toBeInTheDocument();
    expect(screen.getByText("קטגוריה")).toBeInTheDocument();
    expect(screen.getByText("חומרים")).toBeInTheDocument();
    expect(screen.queryByText("92%")).not.toBeInTheDocument();
    expect(screen.getByText(/חשבונית/)).toBeInTheDocument();
    expect(screen.queryByText(/AI/)).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "אישור" }));
    await waitFor(() => {
      expect(calls).toContain("approve_review_item");
    });
    expect(args.find((entry) => isRecord(entry) && entry.p_check_shown === true)).toMatchObject({
      p_id: "r1",
      p_project_id: "p1",
      p_category_id: "c1",
      p_remember: false,
      p_shown_project_id: "p1",
      p_shown_category_id: "c1",
      p_check_shown: true,
    });
    fireEvent.click(await screen.findByRole("button", { name: "ביטול" }));
    await waitFor(() => {
      expect(calls).toContain("reopen_review");
    });
    expect(await screen.findByText("הפריט חזר לתור, והשיוך הקודם שוחזר.")).toBeInTheDocument();
    expect(calls).not.toContain("resolve_review");
  });

  it("shows an info toast when the shown assignment is stale", async () => {
    rpc.impl = (name) => {
      if (name === "list_review_page") {
        return Promise.resolve({
          data: reviewPage([{
            id: "r1",
            transaction_id: "t1",
            description: "מלט",
            doc_date: "2026-09-01",
            amount_net: -100,
            direction: "expense",
            reason: null,
            project_id: "p2",
            category_id: "c1",
            project_name: "ביתא",
            category_name: "חומרים",
            supplier_name: "מחסן",
          }]),
          error: null,
        });
      }
      if (name === "approve_review_item") {
        return Promise.resolve({ data: { ok: false, error: { code: "stale" } }, error: null });
      }
      return Promise.resolve({ data: null, error: null });
    };
    renderAt("/review");
    fireEvent.click(await screen.findByRole("button", { name: "אישור" }));
    expect(await screen.findByText("השיוך עודכן. בדקו את הכרטיס.")).toBeInTheDocument();
    expect(screen.queryByText("הפריט אושר")).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "ניסיון חוזר" })).not.toBeInTheDocument();
    expect(screen.getByText("ביתא")).toBeInTheDocument();
  });

  it("shows an info toast when the item is already closed", async () => {
    let open = true;
    rpc.impl = (name) => {
      if (name === "list_review_page") {
        return Promise.resolve({
          data: reviewPage(open ? [{
            id: "r1",
            transaction_id: "t1",
            description: "מלט",
            doc_date: "2026-09-01",
            amount_net: -100,
            direction: "expense",
            reason: null,
            project_id: "p1",
            category_id: "c1",
            supplier_name: "מחסן",
            project_name: "הרצל",
            category_name: "חומרים",
          }] : []),
          error: null,
        });
      }
      if (name === "approve_review_item") {
        open = false;
        return Promise.resolve({ data: { ok: false, error: { code: "already_closed" } }, error: null });
      }
      return Promise.resolve({ data: null, error: null });
    };
    renderAt("/review");
    fireEvent.click(await screen.findByRole("button", { name: "אישור" }));
    expect(await screen.findByText("הפריט כבר טופל.")).toBeInTheDocument();
    expect(await screen.findByText("הכול אושר")).toBeInTheDocument();
    expect(screen.queryByText("הפריט אושר")).not.toBeInTheDocument();
  });

  it("offers a retry when approve hits a deadlock", async () => {
    rpc.impl = (name) => {
      if (name === "list_review_page") {
        return Promise.resolve({
          data: reviewPage([{
            id: "r1",
            transaction_id: "t1",
            description: "מלט",
            doc_date: "2026-09-01",
            amount_net: -100,
            direction: "expense",
            reason: null,
            project_id: "p1",
            category_id: "c1",
            supplier_name: "מחסן",
            project_name: "הרצל",
            category_name: "חומרים",
          }]),
          error: null,
        });
      }
      if (name === "approve_review_item") {
        return Promise.resolve({
          data: null,
          error: { message: "could not serialize access due to concurrent update", code: "40001" },
        });
      }
      return Promise.resolve({ data: null, error: null });
    };
    renderAt("/review");
    fireEvent.click(await screen.findByRole("button", { name: "אישור" }));
    expect(await screen.findByText("לא הצלחנו לאשר.")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "ניסיון חוזר" })).toBeInTheDocument();
    expect(screen.queryByText("הפריט אושר")).not.toBeInTheDocument();
  });

  it("focuses אישור before retrying a serialization failure", async () => {
    let attempts = 0;
    let focusedAtRetry: string | null = null;
    rpc.impl = (name) => {
      if (name === "list_review_page") {
        return Promise.resolve({
          data: reviewPage([{
            id: "r1",
            transaction_id: "t1",
            description: "מלט",
            doc_date: "2026-09-01",
            amount_net: -100,
            direction: "expense",
            reason: null,
            project_id: "p1",
            category_id: "c1",
            supplier_name: "מחסן",
            project_name: "הרצל",
            category_name: "חומרים",
          }]),
          error: null,
        });
      }
      if (name === "approve_review_item") {
        attempts += 1;
        if (attempts === 1) {
          return Promise.resolve({
            data: null,
            error: { message: "could not serialize access due to concurrent update", code: "40001" },
          });
        }
        focusedAtRetry = document.activeElement?.textContent ?? null;
        return new Promise(() => undefined);
      }
      return Promise.resolve({ data: null, error: null });
    };
    renderAt("/review");
    fireEvent.click(await screen.findByRole("button", { name: "אישור" }));
    const retry = await screen.findByRole("button", { name: "ניסיון חוזר" });
    expect(screen.getByText("לא הצלחנו לאשר.")).toBeInTheDocument();
    retry.focus();
    fireEvent.click(retry);
    await waitFor(() => {
      expect(attempts).toBe(2);
    });
    // The retry starts from אישור, which had the focus, as before.
    expect(focusedAtRetry).toBe("אישור");
    // Decision 0180: the card leaves at once while the retry is still pending, so no approve is busy.
    await waitFor(() => {
      expect(screen.queryByRole("button", { name: "אישור" })).not.toBeInTheDocument();
    });
  });

  it("refreshes the queue when the item is gone", async () => {
    let open = true;
    rpc.impl = (name) => {
      if (name === "list_review_page") {
        return Promise.resolve({
          data: reviewPage(open ? [{
            id: "r1",
            transaction_id: "t1",
            description: "מלט",
            doc_date: "2026-09-01",
            amount_net: -100,
            direction: "expense",
            reason: null,
            project_id: "p1",
            category_id: "c1",
            supplier_name: "מחסן",
            project_name: "הרצל",
            category_name: "חומרים",
          }] : []),
          error: null,
        });
      }
      if (name === "approve_review_item") {
        open = false;
        return Promise.resolve({ data: { ok: false, error: { code: "not_found" } }, error: null });
      }
      return Promise.resolve({ data: null, error: null });
    };
    renderAt("/review");
    fireEvent.click(await screen.findByRole("button", { name: "אישור" }));
    expect(await screen.findByText("לא הצלחנו לאשר.")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "ניסיון חוזר" })).not.toBeInTheDocument();
    expect(screen.queryByText("הפריט אושר")).not.toBeInTheDocument();
    expect(await screen.findByText("הכול אושר")).toBeInTheDocument();
  });

  it("does not treat a malformed approve body as success", async () => {
    rpc.impl = (name) => {
      if (name === "list_review_page") {
        return Promise.resolve({
          data: reviewPage([{
            id: "r1",
            transaction_id: "t1",
            description: "מלט",
            doc_date: "2026-09-01",
            amount_net: -100,
            direction: "expense",
            reason: null,
            project_id: "p1",
            category_id: "c1",
            supplier_name: "מחסן",
            project_name: "הרצל",
            category_name: "חומרים",
          }]),
          error: null,
        });
      }
      if (name === "approve_review_item") return Promise.resolve({ data: { surprise: true }, error: null });
      return Promise.resolve({ data: null, error: null });
    };
    renderAt("/review");
    fireEvent.click(await screen.findByRole("button", { name: "אישור" }));
    expect(await screen.findByText("לא הצלחנו לאשר.")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "ניסיון חוזר" })).not.toBeInTheDocument();
    expect(screen.queryByText("הפריט אושר")).not.toBeInTheDocument();
  });
});

describe("an unchanged complete review", () => {
  function completeReview(): string[] {
    const calls: string[] = [];
    rpc.impl = (name) => {
      calls.push(name);
      if (name === "list_review_page") {
        return Promise.resolve({
          data: reviewPage([{
            id: "r1",
            transaction_id: "t1",
            description: "מלט",
            doc_date: "2026-09-01",
            amount_net: -100,
            direction: "expense",
            reason: "suggested",
            pnl_role: "project",
            share_count: 0,
            project_id: "p1",
            category_id: "c1",
            project_name: "הרצל",
            category_name: "חומרים",
            supplier_name: "מחסן",
            category_suggested: true,
          }]),
          error: null,
        });
      }
      if (name === "get_dashboard") {
        return Promise.resolve({
          data: {
            ...emptyDashboard,
            projects: [
              { id: "p1", name: "הרצל", status: "active", income_agorot: 0, direct_agorot: 0, shared_agorot: 0, profit_before_shared_agorot: 0, profit_agorot: 0 },
            ],
          },
          error: null,
        });
      }
      if (name === "list_categories") {
        return Promise.resolve({
          data: [
            { id: "c1", name: "חומרים", kind: "expense", hidden: false, is_default: true },
            { id: "i1", name: "שכירות", kind: "income", hidden: false, is_default: true },
          ],
          error: null,
        });
      }
      if (name === "resolve_review" || name === "reassign_transaction") {
        return Promise.resolve({ data: null, error: null });
      }
      return Promise.resolve({ data: null, error: null });
    };
    return calls;
  }

  async function openComplete(): Promise<string[]> {
    const calls = completeReview();
    renderAt("/review/change?item=r1");
    expect(await screen.findByRole("button", { name: "פרויקט: הרצל, שינוי" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "קטגוריה: חומרים, שינוי" })).toBeInTheDocument();
    return calls;
  }

  function writes(calls: string[]): string[] {
    return calls.filter((name) => name === "resolve_review" || name === "reassign_transaction");
  }

  it("closes after a reversal pick, with no remember note and no supplier rule", async () => {
    const calls = await openComplete();
    fireEvent.click(screen.getByRole("button", { name: "קטגוריה: חומרים, שינוי" }));
    fireEvent.click(await screen.findByRole("button", { name: "החזר ללקוח" }));
    fireEvent.click(await screen.findByRole("radio", { name: "שכירות" }));
    await waitFor(() => {
      expect(writes(calls)).toContain("resolve_review");
    });
    expect(await screen.findByRole("button", { name: "קטגוריה: שכירות, החזר, שינוי" })).toBeInTheDocument();
    expect(screen.queryByRole("switch", { name: "לזכור לספק הזה" })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "סגירה" }));
    await waitFor(() => {
      expect(screen.queryByRole("dialog", { name: "שינוי שיוך" })).not.toBeInTheDocument();
    });
    expect(screen.queryByText("הזכירה נשמרת עם השיוך. החזירו את המתג כדי לסגור.")).not.toBeInTheDocument();
  });

  it("does not write when ✕ closes an unchanged sheet", async () => {
    const calls = await openComplete();
    fireEvent.click(screen.getByRole("button", { name: "סגירה" }));
    await waitFor(() => {
      expect(screen.queryByRole("dialog", { name: "שינוי שיוך" })).not.toBeInTheDocument();
    });
    expect(writes(calls)).toEqual([]);
  });

  it("does not write when the scrim closes an unchanged sheet", async () => {
    const calls = await openComplete();
    const scrim = document.querySelector("[data-vaul-overlay]");
    if (!(scrim instanceof HTMLElement)) throw new Error("scrim missing");
    fireEvent.pointerDown(scrim, { button: 0, pointerId: 1, pointerType: "mouse" });
    fireEvent.click(scrim);
    await waitFor(() => {
      expect(screen.queryByRole("dialog", { name: "שינוי שיוך" })).not.toBeInTheDocument();
    });
    expect(writes(calls)).toEqual([]);
  });

  it("does not write when back is pressed on an unchanged sheet", async () => {
    const calls = await openComplete();
    const before = writes(calls);
    await act(async () => {
      window.dispatchEvent(new PopStateEvent("popstate"));
      await new Promise((resolve) => {
        window.setTimeout(resolve, 50);
      });
    });
    expect(writes(calls)).toEqual(before);
    expect(screen.getByRole("dialog", { name: "שינוי שיוך" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "פרויקט: הרצל, שינוי" })).toBeInTheDocument();
    expect(screen.getByRole("switch", { name: "לזכור לספק הזה" })).toBeChecked();
    expect(screen.queryByText("הזכירה נשמרת עם השיוך. החזירו את המתג כדי לסגור.")).not.toBeInTheDocument();
    expect(screen.queryByText("בחרו פרויקט וקטגוריה.")).not.toBeInTheDocument();
  });

  it("does not write when a swipe closes an unchanged sheet", async () => {
    const calls = await openComplete();
    await act(async () => {
      await new Promise((resolve) => {
        window.setTimeout(resolve, 550);
      });
    });
    const drawer = document.querySelector("[data-vaul-drawer]");
    if (!(drawer instanceof HTMLElement)) throw new Error("drawer missing");
    HTMLElement.prototype.setPointerCapture = () => undefined;
    fireEvent.pointerDown(drawer, { pointerId: 1, pageX: 20, pageY: 40, clientX: 20, clientY: 40, pointerType: "mouse" });
    await act(async () => {
      await Promise.resolve();
    });
    drawer.style.transform = "matrix(1, 0, 0, 1, 0, 400)";
    fireEvent.pointerUp(drawer, { pointerId: 1, pageX: 20, pageY: 420, clientX: 20, clientY: 420, pointerType: "mouse" });
    await waitFor(() => {
      expect(screen.queryByRole("dialog", { name: "שינוי שיוך" })).not.toBeInTheDocument();
    });
    expect(writes(calls)).toEqual([]);
    // Vaul clears its drag flag 200ms after the swipe. Let that run before the file ends.
    await act(async () => {
      await new Promise((resolve) => {
        window.setTimeout(resolve, 250);
      });
    });
  });

  it("commits a remember change when ✕ closes", async () => {
    const calls = await openComplete();
    fireEvent.click(screen.getByRole("switch", { name: "לזכור לספק הזה" }));
    fireEvent.click(screen.getByRole("button", { name: "סגירה" }));
    await waitFor(() => {
      expect(calls).toContain("resolve_review");
    });
    expect(calls).not.toContain("reassign_transaction");
  });
});
