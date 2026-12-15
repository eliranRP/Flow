import { QueryClient } from "@tanstack/react-query";
import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { type Session } from "@supabase/supabase-js";
import { createMemoryRouter, Outlet, Route, RouterProvider, Routes } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";
import { AuthProvider } from "../auth";
import { refreshLedger } from "../books-focus";
import { renderWithProviders } from "../test-render";
import { ChangeForm, queueAfterFocus, resetReviewListFocus, ReviewAllList, reviewFocusPath, reviewListPath, ReviewScreen, rotateReview } from "./flow-screens";
import { LineSplitScreen } from "./line-split";
import { ViewerPreview } from "../use-is-viewer";
import { reviewPage } from "./review-page-test-support";

// --- review-all.test.tsx

const rpc = vi.hoisted(() => ({
  calls: [] as Array<{ name: string; args?: unknown }>,
  impl: (_name: string, _args?: unknown): Promise<{ data: unknown; error: { message: string } | null }> =>
    Promise.resolve({ data: null, error: null }),
}));

const supabase = {
  auth: {
    onAuthStateChange: (callback: (event: string, session: Session | null) => void) => {
      callback("INITIAL_SESSION", session);
      return { data: { subscription: { unsubscribe: () => undefined } } };
    },
    getSession: () => Promise.resolve({ data: { session } }),
    signOut: () => Promise.resolve({ error: null }),
  },
  rpc: (name: string, args?: unknown) => {
    rpc.calls.push({ name, args });
    return rpc.impl(name, args);
  },
};

vi.mock("../lib/supabase", () => ({
  getSupabase: () => supabase,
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

const dashboard = {
  company_id: "c",
  name: "אלפא",
  vat_registered: true,
  basis: "invoiced",
  from: "2026-09-01",
  to: "2026-09-28",
  income_agorot: 0,
  direct_agorot: 0,
  shared_agorot: 0,
  overhead_agorot: 0,
  expense_agorot: 0,
  net_profit_agorot: 0,
  prev_income_agorot: null,
  prev_expense_agorot: null,
  prev_net_agorot: null,
  active_projects: 2,
  review_count: 2,
  projects: [
    {
      id: "p1",
      name: "הרצל",
      status: "active",
      income_agorot: 0,
      direct_agorot: 0,
      shared_agorot: 0,
      profit_before_shared_agorot: 0,
      profit_agorot: 0,
    },
    {
      id: "p2",
      name: "וילה",
      status: "active",
      income_agorot: 0,
      direct_agorot: 0,
      shared_agorot: 0,
      profit_before_shared_agorot: 0,
      profit_agorot: 0,
    },
  ],
};

const categories = [
  { id: "c1", name: "חומרים", kind: "expense", hidden: false, is_default: false },
  { id: "c2", name: "הובלה", kind: "expense", hidden: false, is_default: false },
];

function reviewRow(id: string, supplier: string, projectId: string | null, extra: Record<string, unknown> = {}) {
  return {
    id,
    transaction_id: `t-${id}`,
    description: supplier,
    doc_date: "2026-09-29",
    amount_net: -10_000,
    direction: "expense",
    reason: null,
    project_id: projectId,
    category_id: "c1",
    project_name: projectId === "p1" ? "הרצל" : projectId === "p2" ? "וילה" : null,
    category_name: "חומרים",
    supplier_name: supplier,
    doc_kind: "invoice",
    auto_approved_today: 3,
    ...extra,
  };
}

function showsPlace(text: string) {
  expect(screen.getByText((_content, element) => {
    return element?.tagName === "SPAN" && element.classList.contains("t-caption") && element.classList.contains("t-muted") && element.textContent === `פריט ${text}`;
  })).toBeInTheDocument();
}

/** אישור ignores a click while the previous write is still busy. */
async function approveWhenIdle(nextHeading: string) {
  await waitFor(() => {
    const button = screen.getByRole("button", { name: "אישור" });
    expect(button).toBeEnabled();
    expect(button).not.toHaveAttribute("aria-busy");
  });
  fireEvent.click(screen.getByRole("button", { name: "אישור" }));
  await act(async () => {
    await Promise.resolve();
    await Promise.resolve();
  });
  expect(await screen.findByRole("heading", { name: nextHeading })).toBeInTheDocument();
}

function renderAt(path: string) {
  return renderWithProviders(
    <AuthProvider>
      <Routes>
        <Route path="/review" element={<ReviewScreen />} />
        <Route path="/review/all" element={<ReviewScreen />} />
        <Route path="/review/change" element={<ChangeForm />} />
        <Route path="/transactions/:transactionId/split-category" element={<LineSplitScreen />} />
      </Routes>
    </AuthProvider>,
    { route: path },
  );
}

afterEach(() => {
  rpc.calls.length = 0;
  rpc.impl = () => Promise.resolve({ data: null, error: null });
  resetReviewListFocus();
});

describe("review list paths", () => {
  it("keeps a project filter on the list and on the opened card", () => {
    expect(reviewListPath("")).toBe("/review/all");
    expect(reviewListPath("?project=p1&preview=1")).toBe("/review/all?project=p1&preview=1");
    const focused = new URL(reviewFocusPath("?project=p1", "r2"), "http://localhost");
    expect(focused.pathname).toBe("/review");
    expect(focused.searchParams.get("project")).toBe("p1");
    expect(focused.searchParams.get("item")).toBe("r2");
    expect(focused.searchParams.get("from")).toBe("all");
    expect(focused.searchParams.get("pick")).toBeNull();
    expect(rotateReview([{ id: "a" }, { id: "b" }, { id: "c" }], "b").map((row) => row.id)).toEqual(["b", "c", "a"]);
    const opened = queueAfterFocus([{ id: "a" }, { id: "b" }, { id: "c" }], "b", null);
    expect(opened.rows.map((row) => row.id)).toEqual(["b", "c", "a"]);
    const next = queueAfterFocus([{ id: "a" }, { id: "c" }], "b", opened.order);
    expect(next.rows.map((row) => row.id)).toEqual(["c", "a"]);
  });
});

describe("review queue list", () => {
  it("puts הצגת הכול in the header and the auto count on the counter line (FLOW-365)", async () => {
    rpc.impl = (name) => {
      if (name === "list_review_page") {
        return Promise.resolve({
          data: reviewPage([{ ...reviewRow("r1", "מחסן הנמל", "p1"), auto_approved_today: 2 }]),
          error: null,
        });
      }
      return Promise.resolve({ data: null, error: null });
    };
    renderAt("/review");
    const link = await screen.findByRole("link", { name: "הצגת הכול" });
    expect(link).toHaveAttribute("href", "/review/all");
    // FLOW-601: the meter waits for the role (list_my_companies), so it can land after the link.
    const meter = await screen.findByRole("meter", { name: "התקדמות התור" });
    const auto = await screen.findByText(/אושרו אוטומטית היום/);
    const card = screen.getByRole("heading", { name: "מחסן הנמל" });
    expect(link.compareDocumentPosition(meter) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    // FLOW-365: the counter line ("פריט i מתוך n" and the auto count) sits above the visit bar, then the card.
    expect(auto.compareDocumentPosition(meter) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(meter.compareDocumentPosition(card) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it("lists every open item, opens that card, and returns to the list", async () => {
    rpc.impl = (name) => {
      if (name === "list_review_page") {
        return Promise.resolve({
          data: reviewPage([reviewRow("r1", "מחסן הנמל", "p1"), reviewRow("r2", "עגורני החוף", "p2")]),
          error: null,
        });
      }
      return Promise.resolve({ data: null, error: null });
    };
    renderAt("/review");
    fireEvent.click(await screen.findByRole("link", { name: "הצגת הכול" }));
    const first = await screen.findByRole("link", { name: /מחסן הנמל/ });
    const second = screen.getByRole("link", { name: /עגורני החוף/ });
    // FLOW-971: one day head with the day's total; each row carries its project and category, and no Jev marks.
    expect(screen.getByText("2 פריטים")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /לאישור הפריט הראשון/ })).toHaveAttribute("href", "/review");
    expect(first).toHaveTextContent("הרצל");
    expect(first).not.toHaveTextContent("✦");
    fireEvent.click(second);
    expect(await screen.findByRole("heading", { name: "עגורני החוף" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "אישור" })).toBeInTheDocument();
    expect(screen.queryByRole("meter", { name: "התקדמות התור" })).not.toBeInTheDocument();
    showsPlace("2 מתוך 2");
    fireEvent.click(screen.getByRole("button", { name: "חזרה" }));
    const opened = await screen.findByRole("link", { name: /עגורני החוף/ });
    expect(screen.getByRole("link", { name: /מחסן הנמל/ })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "אישור" })).not.toBeInTheDocument();
    await waitFor(() => {
      expect(opened).toHaveFocus();
    });
  });

  it("opens the same card when the address is refreshed", async () => {
    rpc.impl = (name) => {
      if (name === "list_review_page") {
        return Promise.resolve({
          data: reviewPage([reviewRow("r1", "מחסן הנמל", "p1"), reviewRow("r2", "עגורני החוף", "p2")]),
          error: null,
        });
      }
      return Promise.resolve({ data: null, error: null });
    };
    renderAt("/review?item=r2&from=all");
    expect(await screen.findByRole("heading", { name: "עגורני החוף" })).toBeInTheDocument();
    // FLOW-327 r1: Back already goes to the list, so the card leaves הצגת הכול out; with Back the
    // header stays on one line so the pinned bar clears the tab bar at 375x667.
    expect(screen.queryByRole("link", { name: "הצגת הכול" })).toBeNull();
    const title = screen.getByRole("heading", { name: "לאישור" });
    expect(title.closest("header")).toHaveClass("ui-page-stacked");
    fireEvent.click(screen.getByRole("button", { name: "חזרה" }));
    expect(await screen.findByRole("link", { name: /מחסן הנמל/ })).toBeInTheDocument();
    expect(screen.queryByRole("heading", { name: "עגורני החוף" })).not.toBeInTheDocument();
  });

  it("does not list another project's items from a filtered queue", async () => {
    rpc.impl = (name, args) => {
      if (name === "list_review_page") {
        return Promise.resolve({
          data: reviewPage([reviewRow("r1", "מחסן הנמל", "p1"), reviewRow("r2", "עגורני החוף", "p2")]),
          error: null,
        });
      }
      if (name === "project_waiting") {
        expect(args).toEqual({ p_project: "p1" });
        return Promise.resolve({
          data: [{
            review_id: "r1",
            transaction_id: "t-r1",
            description: "מחסן הנמל",
            doc_date: "2026-09-29",
            amount_net: -10_000,
            direction: "expense",
            reason: null,
            project_id: "p1",
            category_id: "c1",
            category_name: "חומרים",
            supplier_name: "מחסן הנמל",
          }],
          error: null,
        });
      }
      return Promise.resolve({ data: null, error: null });
    };
    renderAt("/review?project=p1");
    const link = await screen.findByRole("link", { name: "הצגת הכול" });
    expect(link).toHaveAttribute("href", "/review/all?project=p1");
    expect(screen.getByRole("heading", { name: "לאישור" }).closest("header")).toHaveClass("ui-page-stacked");
    fireEvent.click(link);
    expect(await screen.findByRole("link", { name: /מחסן הנמל/ })).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: /עגורני החוף/ })).not.toBeInTheDocument();
  });

  it("opens the project picker from the card and saves only the project", async () => {
    let savedProject = false;
    rpc.impl = (name) => {
      if (name === "list_review_page") {
        return Promise.resolve({
          data: reviewPage([reviewRow("r1", "מחסן הנמל", savedProject ? "p1" : null, {
            category_id: null,
            category_name: null,
            project_name: savedProject ? "הרצל" : null,
            project_suggested: false,
          })]),
          error: null,
        });
      }
      if (name === "get_dashboard") return Promise.resolve({ data: dashboard, error: null });
      if (name === "list_categories") return Promise.resolve({ data: categories, error: null });
      if (name === "resolve_review") {
        savedProject = true;
        return Promise.resolve({ data: null, error: null });
      }
      return Promise.resolve({ data: null, error: null });
    };
    renderAt("/review");
    // The no-suggestion project row carries the current copy; the picker opens from it.
    fireEvent.click(await screen.findByRole("button", { name: "פרויקט: אין הצעה · הקישו לבחירה, חסר" }, { timeout: 2500 }));
    expect(await screen.findByRole("heading", { name: "בחירת פרויקט" })).toBeInTheDocument();
    // FLOW-365: a pick saves that one field and returns to the card; there is no שמירה.
    fireEvent.click(await screen.findByRole("radio", { name: "הרצל" }, { timeout: 2500 }));
    await waitFor(() => {
      expect(rpc.calls.some((call) => call.name === "resolve_review")).toBe(true);
    });
    expect(rpc.calls.find((call) => call.name === "resolve_review")?.args).toEqual({
      p_id: "r1",
      p_action: "changed",
      p_resolve: false,
      p_project_id: "p1",
      p_remember: true,
    });
    expect(await screen.findByRole("heading", { name: "מחסן הנמל" })).toBeInTheDocument();
    expect(await screen.findByRole("button", { name: "פרויקט: הרצל" })).toBeInTheDocument();
    // FLOW-960: אישור is never a dead button; with the category still missing it opens that picker.
    expect(screen.getByRole("button", { name: "אישור" })).toBeEnabled();
    expect(screen.queryByText("בחרו פרויקט וקטגוריה.")).not.toBeInTheDocument();
  });

  it("saves a category on a card with no project and stays there", async () => {
    let savedCategory = false;
    rpc.impl = (name) => {
      if (name === "list_review_page") {
        return Promise.resolve({
          data: reviewPage([reviewRow("r1", "מחסן הנמל", null, savedCategory
            ? { category_id: "c1", category_name: "חומרים", category_suggested: false, project_name: null }
            : { category_id: null, category_name: null, project_name: null })]),
          error: null,
        });
      }
      if (name === "get_dashboard") return Promise.resolve({ data: dashboard, error: null });
      if (name === "list_categories") return Promise.resolve({ data: categories, error: null });
      if (name === "resolve_review") {
        savedCategory = true;
        return Promise.resolve({ data: null, error: null });
      }
      return Promise.resolve({ data: null, error: null });
    };
    renderAt("/review");
    fireEvent.click(await screen.findByRole("button", { name: "קטגוריה: לא נבחר, חסר" }));
    fireEvent.click(await screen.findByRole("radio", { name: "חומרים" }));
    await waitFor(() => {
      expect(rpc.calls.some((call) => call.name === "resolve_review")).toBe(true);
    });
    expect(rpc.calls.find((call) => call.name === "resolve_review")?.args).toEqual({
      p_id: "r1",
      p_action: "changed",
      p_resolve: false,
      p_category_id: "c1",
    });
    expect(await screen.findByRole("heading", { name: "מחסן הנמל" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "קטגוריה: חומרים" })).toBeInTheDocument();
    expect(screen.queryByText("חסר פרויקט, הקישו לבחירה")).not.toBeInTheDocument();
    expect(screen.queryByRole("heading", { name: "שינוי שיוך" })).not.toBeInTheDocument();
  });

  it("saves a complete category tap and returns to the same card", async () => {
    let savedCategory = false;
    rpc.impl = (name) => {
      if (name === "list_review_page") {
        return Promise.resolve({
          data: reviewPage([reviewRow("r1", "מחסן הנמל", "p1", savedCategory ? { category_id: "c2", category_name: "הובלה", category_suggested: false } : {})]),
          error: null,
        });
      }
      if (name === "get_dashboard") return Promise.resolve({ data: dashboard, error: null });
      if (name === "list_categories") return Promise.resolve({ data: categories, error: null });
      if (name === "resolve_review") {
        savedCategory = true;
        return Promise.resolve({ data: null, error: null });
      }
      return Promise.resolve({ data: null, error: null });
    };
    renderAt("/review");
    fireEvent.click(await screen.findByRole("button", { name: "קטגוריה: חומרים, הצעה" }));
    fireEvent.click(await screen.findByRole("radio", { name: "הובלה" }));
    await waitFor(() => {
      expect(rpc.calls.some((call) => call.name === "resolve_review")).toBe(true);
    });
    const saved = rpc.calls.find((call) => call.name === "resolve_review");
    expect(saved?.args).toEqual({
      p_id: "r1",
      p_action: "changed",
      p_resolve: false,
      p_category_id: "c2",
    });
    expect(await screen.findByRole("heading", { name: "מחסן הנמל" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "קטגוריה: הובלה" })).toBeInTheDocument();
    expect(screen.queryByRole("heading", { name: "שינוי שיוך" })).not.toBeInTheDocument();
    expect(screen.queryByRole("heading", { name: "בחירת קטגוריה" })).not.toBeInTheDocument();
  });

  it("closes a card-line picker back to the card", async () => {
    rpc.impl = (name) => {
      if (name === "list_review_page") return Promise.resolve({ data: reviewPage([reviewRow("r1", "מחסן הנמל", "p1")]), error: null });
      if (name === "get_dashboard") return Promise.resolve({ data: dashboard, error: null });
      if (name === "list_categories") return Promise.resolve({ data: categories, error: null });
      return Promise.resolve({ data: null, error: null });
    };
    renderAt("/review");
    fireEvent.click(await screen.findByRole("button", { name: "קטגוריה: חומרים, הצעה" }));
    const dialog = await screen.findByRole("dialog", { name: "בחירת קטגוריה" });
    expect(screen.getByRole("heading", { name: "בחירת קטגוריה" })).toBeInTheDocument();
    fireEvent.click(within(dialog).getByRole("button", { name: "סגירה" }));
    expect(await screen.findByRole("heading", { name: "מחסן הנמל" })).toBeInTheDocument();
    expect(screen.queryByRole("heading", { name: "שינוי שיוך" })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "קטגוריה: חומרים, הצעה" }));
    const again = await screen.findByRole("dialog", { name: "בחירת קטגוריה" });
    fireEvent.click(within(again).getByRole("button", { name: "סגירה" }));
    expect(await screen.findByRole("heading", { name: "מחסן הנמל" })).toBeInTheDocument();
    expect(screen.queryByRole("heading", { name: "בחירת קטגוריה" })).not.toBeInTheDocument();
  });

  it("opens the split from the project row and keeps the middle dot", async () => {
    rpc.impl = (name) => {
      if (name === "list_review_page") {
        return Promise.resolve({
          data: reviewPage([reviewRow("r1", "עגורני החוף", null, {
            reason: "missing_category",
            pnl_role: "shared",
            share_count: 2,
            category_id: null,
            category_name: null,
            project_name: null,
          })]),
          error: null,
        });
      }
      return Promise.resolve({ data: null, error: null });
    };
    renderAt("/review");
    expect(await screen.findByRole("button", { name: "פרויקט: מפוצל · 2 פרויקטים" })).toBeInTheDocument();
    expect(screen.queryByText("חסר קטגוריה, הקישו לבחירה")).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "פרויקט: מפוצל · 2 פרויקטים" }));
    expect(await screen.findByRole("heading", { name: "פיצול" })).toBeInTheDocument();
    expect(rpc.calls.some((call) => call.name === "collapse_split")).toBe(false);
  });

  it("saves a split category from the card row", async () => {
    rpc.impl = (name) => {
      if (name === "list_review_page") {
        return Promise.resolve({
          data: reviewPage([reviewRow("r1", "עגורני החוף", null, {
            reason: "missing_category",
            pnl_role: "shared",
            share_count: 2,
            category_id: null,
            category_name: null,
            project_name: null,
          })]),
          error: null,
        });
      }
      if (name === "get_dashboard") return Promise.resolve({ data: dashboard, error: null });
      if (name === "list_categories") return Promise.resolve({ data: categories, error: null });
      if (name === "set_transaction_category") return Promise.resolve({ data: "undo-1", error: null });
      return Promise.resolve({ data: null, error: null });
    };
    renderAt("/review");
    fireEvent.click(await screen.findByRole("button", { name: "קטגוריה: לא נבחר, חסר" }));
    fireEvent.click(await screen.findByRole("radio", { name: "חומרים" }));
    await waitFor(() => {
      expect(rpc.calls.some((call) => call.name === "set_transaction_category")).toBe(true);
    });
    expect(rpc.calls.find((call) => call.name === "set_transaction_category")?.args).toEqual({
      p_id: "t-r1",
      p_category_id: "c1",
      p_resolve: false,
    });
    expect(rpc.calls.some((call) => call.name === "resolve_review")).toBe(false);
  });

  it("advances to the following list item after אישור", async () => {
    let open = true;
    rpc.impl = (name) => {
      if (name === "list_review_page") {
        const rows = [
          reviewRow("r1", "מחסן הנמל", "p1"),
          reviewRow("r2", "עגורני החוף", "p2"),
          reviewRow("r3", "ברזל לדוגמה", "p1"),
        ];
        return Promise.resolve({ data: reviewPage(open ? rows : rows.filter((row) => row.id !== "r2")), error: null });
      }
      if (name === "approve_review_item") {
        open = false;
        return Promise.resolve({ data: null, error: null });
      }
      return Promise.resolve({ data: null, error: null });
    };
    renderAt("/review");
    fireEvent.click(await screen.findByRole("link", { name: "הצגת הכול" }));
    fireEvent.click(await screen.findByRole("link", { name: /עגורני החוף/ }));
    expect(await screen.findByRole("heading", { name: "עגורני החוף" })).toBeInTheDocument();
    await approveWhenIdle("ברזל לדוגמה");
    expect(screen.queryByRole("heading", { name: "מחסן הנמל" })).not.toBeInTheDocument();
  });

  it("keeps the list order across three approvals", async () => {
    const names = ["מחסן הנמל", "עגורני החוף", "ברזל לדוגמה", "צבע לדוגמה", "חשמלאות לדוגמה"];
    const removed = new Set<string>();
    rpc.impl = (name, args) => {
      if (name === "list_review_page") {
        const rows = names.map((supplier, index) => reviewRow(`r${String(index + 1)}`, supplier, "p1"));
        return Promise.resolve({ data: reviewPage(rows.filter((row) => !removed.has(row.id))), error: null });
      }
      if (name === "approve_review_item") {
        const id = (args as { p_id?: string } | undefined)?.p_id;
        if (id) removed.add(id);
        return Promise.resolve({ data: null, error: null });
      }
      return Promise.resolve({ data: null, error: null });
    };
    renderAt("/review");
    fireEvent.click(await screen.findByRole("link", { name: "הצגת הכול" }));
    fireEvent.click(await screen.findByRole("link", { name: /ברזל לדוגמה/ }));
    expect(await screen.findByRole("heading", { name: "ברזל לדוגמה" })).toBeInTheDocument();
    showsPlace("3 מתוך 5");
    await approveWhenIdle("צבע לדוגמה");
    showsPlace("3 מתוך 4");
    await approveWhenIdle("חשמלאות לדוגמה");
    showsPlace("3 מתוך 3");
    await approveWhenIdle("מחסן הנמל");
    expect(screen.queryByRole("heading", { name: "עגורני החוף" })).not.toBeInTheDocument();
    showsPlace("1 מתוך 2");
  });

  it("leaves the queue at /review after the last list item", async () => {
    let open = true;
    rpc.impl = (name) => {
      if (name === "list_review_page") {
        return Promise.resolve({ data: reviewPage(open ? [reviewRow("r1", "מחסן הנמל", "p1")] : []), error: null });
      }
      if (name === "approve_review_item") {
        open = false;
        return Promise.resolve({ data: null, error: null });
      }
      return Promise.resolve({ data: null, error: null });
    };
    const router = createMemoryRouter(
      [
        { path: "/review", element: <ReviewScreen /> },
        { path: "/review/all", element: <ReviewScreen /> },
      ],
      { initialEntries: ["/review"] },
    );
    renderWithProviders(
      <AuthProvider>
        <RouterProvider router={router} />
      </AuthProvider>,
      { memoryRouter: false },
    );
    fireEvent.click(await screen.findByRole("link", { name: "הצגת הכול" }));
    fireEvent.click(await screen.findByRole("link", { name: /מחסן הנמל/ }));
    fireEvent.click(await screen.findByRole("button", { name: "אישור" }));
    expect(await screen.findByText("הכול אושר")).toBeInTheDocument();
    await waitFor(() => {
      expect(router.state.location.pathname).toBe("/review");
    });
    expect(router.state.location.search).not.toContain("from=all");
  });

  it("does not replace the change sheet when the open item leaves", async () => {
    rpc.impl = (name) => {
      if (name === "list_review_page") {
        return Promise.resolve({ data: reviewPage([reviewRow("r2", "עגורני החוף", "p1")]), error: null });
      }
      if (name === "get_dashboard") return Promise.resolve({ data: dashboard, error: null });
      if (name === "list_categories") return Promise.resolve({ data: categories, error: null });
      return Promise.resolve({ data: null, error: null });
    };
    const router = createMemoryRouter(
      [
        {
          element: <><ReviewScreen /><Outlet /></>,
          children: [
            { path: "/review", element: null },
            { path: "/review/all", element: null },
            { path: "/review/change", element: <ChangeForm /> },
          ],
        },
      ],
      { initialEntries: ["/review/change?item=r1&from=all"] },
    );
    renderWithProviders(
      <AuthProvider>
        <RouterProvider router={router} />
      </AuthProvider>,
      { memoryRouter: false },
    );
    expect(await screen.findByRole("dialog", { name: "שינוי שיוך" })).toBeInTheDocument();
    await waitFor(() => {
      expect(router.state.location.pathname).toBe("/review/change");
    });
    expect(router.state.location.search).toContain("item=r1");
  });

  it("still advances on /review when the focused item has left", async () => {
    rpc.impl = (name) => {
      if (name === "list_review_page") {
        return Promise.resolve({ data: reviewPage([reviewRow("r2", "עגורני החוף", "p1")]), error: null });
      }
      return Promise.resolve({ data: null, error: null });
    };
    const router = createMemoryRouter(
      [
        {
          element: <><ReviewScreen /><Outlet /></>,
          children: [
            { path: "/review", element: null },
            { path: "/review/change", element: <ChangeForm /> },
          ],
        },
      ],
      { initialEntries: ["/review?item=r1&from=all"] },
    );
    renderWithProviders(
      <AuthProvider>
        <RouterProvider router={router} />
      </AuthProvider>,
      { memoryRouter: false },
    );
    expect(await screen.findByRole("heading", { name: "עגורני החוף" })).toBeInTheDocument();
    await waitFor(() => {
      expect(router.state.location.search).toContain("item=r2");
    });
    expect(router.state.location.pathname).toBe("/review");
  });

  it("sends a refreshed change picker back to the summary", async () => {
    rpc.impl = (name) => {
      if (name === "list_review_page") {
        return Promise.resolve({
          data: reviewPage([reviewRow("r1", "מחסן הנמל", null, { category_id: null, category_name: null, project_name: null })]),
          error: null,
        });
      }
      if (name === "get_dashboard") return Promise.resolve({ data: dashboard, error: null });
      if (name === "list_categories") return Promise.resolve({ data: categories, error: null });
      return Promise.resolve({ data: null, error: null });
    };
    renderAt("/review/change?item=r1&pick=category");
    const dialog = await screen.findByRole("dialog", { name: "בחירת קטגוריה" });
    fireEvent.click(within(dialog).getByRole("button", { name: "סגירה" }));
    expect(await screen.findByRole("heading", { name: "שינוי שיוך" })).toBeInTheDocument();
    // FLOW-971: each missing field says so under its row, and the row points at its message.
    expect(await screen.findByText("בחרו פרויקט")).toHaveAttribute("id", "change-error-project");
    expect(screen.getByText("בחרו קטגוריה")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /^קטגוריה: לא נבחר/ })).toHaveAttribute("aria-describedby", "change-error-category");
    expect(screen.queryByRole("heading", { name: "בחירת קטגוריה" })).not.toBeInTheDocument();
  });

  it("returns focus to the line that opened the picker", async () => {
    rpc.impl = (name) => {
      if (name === "list_review_page") return Promise.resolve({ data: reviewPage([reviewRow("r1", "מחסן הנמל", "p1")]), error: null });
      if (name === "get_dashboard") return Promise.resolve({ data: dashboard, error: null });
      if (name === "list_categories") return Promise.resolve({ data: categories, error: null });
      return Promise.resolve({ data: null, error: null });
    };
    const router = createMemoryRouter(
      [
        {
          element: <><ReviewScreen /><Outlet /></>,
          children: [
            { path: "/review", element: null },
            { path: "/review/change", element: <ChangeForm /> },
          ],
        },
      ],
      { initialEntries: ["/review"] },
    );
    renderWithProviders(
      <AuthProvider>
        <RouterProvider router={router} />
      </AuthProvider>,
      { memoryRouter: false },
    );
    const line = await screen.findByRole("button", { name: "קטגוריה: חומרים, הצעה" });
    fireEvent.click(line);
    const dialog = await screen.findByRole("dialog", { name: "בחירת קטגוריה" });
    fireEvent.click(within(dialog).getByRole("button", { name: "סגירה" }));
    await waitFor(() => {
      expect(screen.getByRole("button", { name: "קטגוריה: חומרים, הצעה" })).toHaveFocus();
    });
  });

  it("returns focus to the line on a list-opened card", async () => {
    rpc.impl = (name) => {
      if (name === "list_review_page") {
        return Promise.resolve({
          data: reviewPage([reviewRow("r2", "עגורני החוף", "p2"), reviewRow("r1", "מחסן הנמל", "p1")]),
          error: null,
        });
      }
      if (name === "get_dashboard") return Promise.resolve({ data: dashboard, error: null });
      if (name === "list_categories") return Promise.resolve({ data: categories, error: null });
      return Promise.resolve({ data: null, error: null });
    };
    const router = createMemoryRouter(
      [
        {
          element: <><ReviewScreen /><Outlet /></>,
          children: [
            { path: "/review", element: null },
            { path: "/review/change", element: <ChangeForm /> },
          ],
        },
      ],
      { initialEntries: ["/review?item=r1&from=all"] },
    );
    renderWithProviders(
      <AuthProvider>
        <RouterProvider router={router} />
      </AuthProvider>,
      { memoryRouter: false },
    );
    expect(await screen.findByRole("heading", { name: "מחסן הנמל" })).toBeInTheDocument();
    const line = screen.getByRole("button", { name: "קטגוריה: חומרים, הצעה" });
    fireEvent.click(line);
    const dialog = await screen.findByRole("dialog", { name: "בחירת קטגוריה" });
    expect(screen.getByRole("heading", { name: "מחסן הנמל", hidden: true })).toBeInTheDocument();
    fireEvent.click(within(dialog).getByRole("button", { name: "סגירה" }));
    await waitFor(() => {
      expect(screen.getByRole("button", { name: "קטגוריה: חומרים, הצעה" })).toHaveFocus();
    });
    expect(screen.getByRole("heading", { name: "מחסן הנמל" })).toBeInTheDocument();
  });

  it("returns focus to the line after back on a list-opened card", async () => {
    rpc.impl = (name) => {
      if (name === "list_review_page") {
        return Promise.resolve({
          data: reviewPage([reviewRow("r2", "עגורני החוף", "p2"), reviewRow("r1", "מחסן הנמל", "p1")]),
          error: null,
        });
      }
      if (name === "get_dashboard") return Promise.resolve({ data: dashboard, error: null });
      if (name === "list_categories") return Promise.resolve({ data: categories, error: null });
      return Promise.resolve({ data: null, error: null });
    };
    const router = createMemoryRouter(
      [
        {
          element: <><ReviewScreen /><Outlet /></>,
          children: [
            { path: "/review", element: null },
            { path: "/review/change", element: <ChangeForm /> },
          ],
        },
      ],
      { initialEntries: ["/review?item=r1&from=all"] },
    );
    renderWithProviders(
      <AuthProvider>
        <RouterProvider router={router} />
      </AuthProvider>,
      { memoryRouter: false },
    );
    fireEvent.click(await screen.findByRole("button", { name: "קטגוריה: חומרים, הצעה" }));
    const dialog = await screen.findByRole("dialog", { name: "בחירת קטגוריה" });
    fireEvent.click(within(dialog).getByRole("button", { name: "סגירה" }));
    await waitFor(() => {
      expect(screen.getByRole("button", { name: "קטגוריה: חומרים, הצעה" })).toHaveFocus();
    });
  });

  it("returns a complete picker to the summary, and the next step brings it back", async () => {
    rpc.impl = (name) => {
      if (name === "list_review_page") return Promise.resolve({ data: reviewPage([reviewRow("r1", "מחסן הנמל", "p1")]), error: null });
      if (name === "get_dashboard") return Promise.resolve({ data: dashboard, error: null });
      if (name === "list_categories") return Promise.resolve({ data: categories, error: null });
      return Promise.resolve({ data: null, error: null });
    };
    const router = createMemoryRouter(
      [{ path: "/review/change", element: <ChangeForm /> }],
      { initialEntries: ["/review/change?item=r1"] },
    );
    renderWithProviders(
      <AuthProvider>
        <RouterProvider router={router} />
      </AuthProvider>,
      { memoryRouter: false },
    );
    fireEvent.click(await screen.findByRole("button", { name: "קטגוריה: חומרים, שינוי" }));
    const dialog = await screen.findByRole("dialog", { name: "בחירת קטגוריה" });
    fireEvent.click(within(dialog).getByRole("button", { name: "סגירה" }));
    expect(await screen.findByRole("heading", { name: "שינוי שיוך" })).toBeInTheDocument();
    expect(screen.getByRole("dialog", { name: "שינוי שיוך" })).toBeInTheDocument();
    await router.navigate(1);
    expect(await screen.findByRole("heading", { name: "בחירת קטגוריה" })).toBeInTheDocument();
    await router.navigate(-1);
    expect(await screen.findByRole("heading", { name: "שינוי שיוך" })).toBeInTheDocument();
  });

  it("keeps the dashboard after review is mounted, a reader joins, and the ledger refreshes", async () => {
    let releaseApprove: () => void = () => undefined;
    const approveGate = new Promise<void>((resolve) => {
      releaseApprove = resolve;
    });
    rpc.impl = (name) => {
      if (name === "list_review_page") return Promise.resolve({ data: reviewPage([reviewRow("r1", "מחסן הנמל", "p1")]), error: null });
      if (name === "get_dashboard") return Promise.resolve({ data: dashboard, error: null });
      if (name === "list_categories") return Promise.resolve({ data: categories, error: null });
      if (name === "approve_review_item") return approveGate.then(() => ({ data: null, error: null }));
      return Promise.resolve({ data: null, error: null });
    };
    const router = createMemoryRouter(
      [{
        element: <><ReviewScreen /><Outlet /></>,
        children: [
          { path: "/review", element: null },
          { path: "/review/change", element: <ChangeForm /> },
        ],
      }],
      { initialEntries: ["/review"] },
    );
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    renderWithProviders(
      <AuthProvider>
        <RouterProvider router={router} />
      </AuthProvider>,
      { memoryRouter: false, client },
    );
    expect(await screen.findByRole("button", { name: "אישור" })).toBeInTheDocument();
    await router.navigate("/review/change?item=r1");
    expect(await screen.findByRole("heading", { name: "שינוי שיוך" })).toBeInTheDocument();
    await waitFor(() => {
      const settled = client.getQueryCache().findAll({ queryKey: ["dashboard"] });
      expect(settled.some((query) => query.state.data != null && query.state.fetchStatus === "idle")).toBe(true);
    });
    const before = rpc.calls.filter((call) => call.name === "get_dashboard").length;
    expect(before).toBeGreaterThan(0);
    fireEvent.click(screen.getByRole("button", { name: "אישור", hidden: true }));
    // The card leaves the queue at once, while approve_review_item is still pending (decision 0180).
    await waitFor(() => {
      expect(screen.queryByRole("button", { name: "אישור", hidden: true })).not.toBeInTheDocument();
    });
    expect(rpc.calls.some((call) => call.name === "approve_review_item")).toBe(true);
    await act(async () => {
      refreshLedger(client);
      await client.invalidateQueries({ queryKey: ["dashboard"] });
    });
    expect(rpc.calls.filter((call) => call.name === "get_dashboard").length).toBeGreaterThan(before);
    const cached = client.getQueryCache().findAll({ queryKey: ["dashboard"] });
    expect(cached.some((query) => query.state.data != null)).toBe(true);
    releaseApprove();
    expect(await screen.findByText("הפריט אושר")).toBeInTheDocument();
  });
});

describe("review amounts keep their currency", () => {
  it("shows a dollar review row as dollars", () => {
    renderWithProviders(
      <ReviewAllList
        rows={[{
          id: "r-usd",
          transaction_id: "t-usd",
          description: "Pending credit",
          doc_date: "2026-09-03",
          amount_net: 10000n,
          currency: "USD",
          direction: "income",
          reason: "suggested",
          project_id: null,
          category_id: null,
          supplier_name: null,
        }]}
        search=""
        backTo="/review"
      />,
    );
    expect(screen.getByRole("link", { name: /Pending credit/ }).querySelector(".ui-review-all-amount")).toHaveTextContent(/^\+\$100$/);
    expect(screen.getByRole("link", { name: /Pending credit/ }).querySelector(".ui-review-all-in")).not.toBeNull();
    expect(screen.queryByText("₪100")).not.toBeInTheDocument();
  });
});
// --- review-all-bar.test.tsx

function renderWithLine(path: string, options?: { viewer?: boolean }) {
  const routes = (
    <Routes>
      <Route path="/review" element={<ReviewScreen />} />
      <Route path="/review/all" element={<ReviewScreen />} />
      <Route path="/review/change" element={<h1>שינוי</h1>} />
      <Route path="/transactions/:transactionId/split-category" element={<h1>עורך הפיצול</h1>} />
      <Route path="/transactions/:transactionId" element={<h1>תנועה</h1>} />
    </Routes>
  );
  return renderWithProviders(
    <AuthProvider>{options?.viewer ? <ViewerPreview>{routes}</ViewerPreview> : routes}</AuthProvider>,
    { route: path },
  );
}

describe("the pinned review bar (FLOW-327)", () => {
  it("puts אישור, שינוי and דלג in one bar above the tab bar, and דלג sends the card to the end", async () => {
    rpc.impl = (name) => {
      if (name === "list_review_page") return Promise.resolve({ data: reviewPage([reviewRow("r1", "מחסן הנמל", "p1"), reviewRow("r2", "עגורני החוף", "p2")]), error: null });
      return Promise.resolve({ data: null, error: null });
    };
    renderWithLine("/review");
    const approve = await screen.findByRole("button", { name: "אישור" });
    const bar = approve.closest(".ui-action-bar");
    expect(bar).toHaveAttribute("data-place", "tabbar");
    expect(bar).toHaveAttribute("data-toast-floor");
    expect(within(bar as HTMLElement).getByRole("link", { name: "שינוי" })).toBeInTheDocument();
    const skip = within(bar as HTMLElement).getByRole("button", { name: "דלג" });
    expect(document.querySelector(".ui-review-queue")).toHaveAttribute("data-bar");
    expect(screen.getByText(/^פריט /)).toBeInTheDocument();
    fireEvent.click(skip);
    // FLOW-365: דלג moves the card to the end of the queue on this device; nothing is written.
    expect(await screen.findByRole("heading", { name: "עגורני החוף" })).toBeInTheDocument();
    expect(rpc.calls.some((call) => call.name === "resolve_review")).toBe(false);
  });

  it("keeps focus on the bar's first button when the next card is a split_mismatch (FLOW-327 r1)", async () => {
    let skipped = false;
    rpc.impl = (name) => {
      if (name === "list_review_page") {
        const mismatch = reviewRow("r2", "עגורני החוף", "p2", { reason: "split_mismatch" });
        return Promise.resolve({ data: reviewPage(skipped ? [mismatch] : [reviewRow("r1", "מחסן הנמל", "p1"), mismatch]), error: null });
      }
      if (name === "approve_review_item") skipped = true;
      return Promise.resolve({ data: null, error: null });
    };
    renderWithLine("/review");
    const approve = await screen.findByRole("button", { name: "אישור" });
    approve.focus();
    fireEvent.click(approve);
    expect(await screen.findByRole("heading", { name: "עגורני החוף" })).toBeInTheDocument();
    await waitFor(() => {
      expect(screen.getByRole("button", { name: "עדכון הפיצול" })).toHaveFocus();
    });
  });

  it("moves focus to אישור when the next card is a normal card (FLOW-327 r2)", async () => {
    let skipped = false;
    rpc.impl = (name) => {
      if (name === "list_review_page") {
        const next = reviewRow("r2", "עגורני החוף", "p2");
        return Promise.resolve({ data: reviewPage(skipped ? [next] : [reviewRow("r1", "מחסן הנמל", "p1"), next]), error: null });
      }
      if (name === "resolve_review") skipped = true;
      return Promise.resolve({ data: null, error: null });
    };
    renderWithLine("/review");
    const skip = await screen.findByRole("button", { name: "דלג" });
    skip.focus();
    fireEvent.click(skip);
    // A browser drops focus to the page when the button goes disabled; jsdom does not.
    (document.activeElement as HTMLElement | null)?.blur();
    expect(await screen.findByRole("heading", { name: "עגורני החוף" })).toBeInTheDocument();
    await waitFor(() => {
      expect(screen.getByRole("button", { name: "אישור" })).toHaveFocus();
    });
  });

  it("disables דלג while אישור is writing (FLOW-327 r1)", async () => {
    rpc.impl = (name) => {
      if (name === "list_review_page") return Promise.resolve({ data: reviewPage([reviewRow("r1", "מחסן הנמל", "p1"), reviewRow("r2", "עגורני החוף", "p2")]), error: null });
      if (name === "approve_review_item") return new Promise(() => undefined);
      return Promise.resolve({ data: null, error: null });
    };
    renderWithLine("/review");
    const approve = await screen.findByRole("button", { name: "אישור" });
    const skip = screen.getByRole("button", { name: "דלג" });
    expect(skip).toBeEnabled();
    fireEvent.click(approve);
    await waitFor(() => {
      expect(rpc.calls.some((call) => call.name === "approve_review_item")).toBe(true);
    });
    await waitFor(() => {
      expect(screen.getByRole("button", { name: "דלג" })).toBeDisabled();
    });
    fireEvent.click(screen.getByRole("button", { name: "דלג" }));
    expect(rpc.calls.some((call) => call.name === "resolve_review")).toBe(false);
  });

  it("says why when both fields are missing, and points the button at it", async () => {
    rpc.impl = (name) => {
      if (name === "list_review_page") return Promise.resolve({ data: reviewPage([reviewRow("r1", "מחסן הנמל", null, { category_id: null, category_name: null })]), error: null });
      return Promise.resolve({ data: null, error: null });
    };
    renderWithLine("/review");
    const pick = await screen.findByRole("button", { name: "אישור" });
    expect(pick).toBeEnabled();
    const hint = screen.getByText("בחרו פרויקט וקטגוריה");
    // FLOW-960: it also points at the line under the bar.
    expect(pick.getAttribute("aria-describedby")?.split(" ")).toEqual([hint.id, "review-bar-hint"]);
    expect(hint.closest(".ui-review")).not.toBeNull();
  });

  it("does not say it when only one field is missing", async () => {
    rpc.impl = (name) => {
      if (name === "list_review_page") return Promise.resolve({ data: reviewPage([reviewRow("r1", "מחסן הנמל", null)]), error: null });
      return Promise.resolve({ data: null, error: null });
    };
    renderWithLine("/review");
    const pick = await screen.findByRole("button", { name: "אישור" });
    // FLOW-960: only the line under the bar, not the both-missing sentence.
    expect(pick).toHaveAttribute("aria-describedby", "review-bar-hint");
    expect(screen.queryByText("בחרו פרויקט וקטגוריה")).toBeNull();
  });

  it("a split_mismatch card leads with עדכון הפיצול; להשאיר כך approves the line as it stands (FLOW-333 C2, C8)", async () => {
    rpc.impl = (name) => {
      if (name === "list_review_page") return Promise.resolve({ data: reviewPage([reviewRow("r1", "מחסן הנמל", "p1", { reason: "split_mismatch" })]), error: null });
      if (name === "get_line_split") {
        return Promise.resolve({
          data: { parts: [
            { id: "a", category_id: "c1", category_name: "חומרים", project_id: null, project_name: null, amount_minor: -6000 },
            { id: "b", category_id: "c2", category_name: "הובלה", project_id: null, project_name: null, amount_minor: -3000 },
          ], transaction_id: "t-r1", line_minor: -10000, parts_match: false },
          error: null,
        });
      }
      if (name === "approve_review_item") return Promise.resolve({ data: { ok: true }, error: null });
      return Promise.resolve({ data: null, error: null });
    };
    renderWithLine("/review");
    const fix = await screen.findByRole("button", { name: "עדכון הפיצול" });
    expect(fix.closest(".ui-action-bar")).not.toBeNull();
    expect(screen.queryByRole("link", { name: "שינוי" })).toBeNull();
    expect(screen.queryByRole("button", { name: "אישור" })).toBeNull();
    const keep = screen.getByRole("button", { name: "להשאיר כך" });
    expect(keep).toHaveAttribute("aria-describedby", "review-mismatch");
    expect(document.getElementById("review-mismatch")).toHaveTextContent("הפיצול לא תואם את סכום השורה בבנק.");
    expect(screen.getByRole("button", { name: "דלג" })).toBeInTheDocument();
    expect(screen.queryByText("הצעה")).toBeNull();
    await waitFor(() => {
      expect(document.querySelector(".ui-review-split-row")).toHaveTextContent("מפוצל · 2 חלקים");
    });
    expect(rpc.calls.find((call) => call.name === "get_line_split")?.args).toEqual({ p_transaction_id: "t-r1" });
    fireEvent.click(keep);
    await waitFor(() => {
      expect(rpc.calls.some((call) => call.name === "approve_review_item")).toBe(true);
    });
  });

  it("עדכון הפיצול opens the parts editor", async () => {
    rpc.impl = (name) => {
      if (name === "list_review_page") return Promise.resolve({ data: reviewPage([reviewRow("r1", "מחסן הנמל", "p1", { reason: "split_mismatch" })]), error: null });
      return Promise.resolve({ data: null, error: null });
    };
    renderWithLine("/review");
    fireEvent.click(await screen.findByRole("button", { name: "עדכון הפיצול" }));
    expect(await screen.findByRole("heading", { name: "עורך הפיצול" })).toBeInTheDocument();
  });

  it("shows no flag and no error when the anomaly read fails", async () => {
    rpc.impl = (name) => {
      if (name === "list_review_page") return Promise.resolve({ data: reviewPage([reviewRow("r1", "מחסן הנמל", "p1")]), error: null });
      if (name === "review_anomalies") return Promise.resolve({ data: null, error: { message: "forbidden" } });
      return Promise.resolve({ data: null, error: null });
    };
    renderWithLine("/review");
    expect(await screen.findByRole("button", { name: "אישור" })).toBeInTheDocument();
    await waitFor(() => {
      expect(rpc.calls.some((call) => call.name === "review_anomalies")).toBe(true);
    });
    expect(document.querySelector(".ui-review-flag, .ui-review-flag-quiet")).toBeNull();
    expect(document.querySelector(".ui-toast-bad")).toBeNull();
  });
});

describe("the review queue acceptance (FLOW-365)", () => {
  it("keeps the thread sheet's לאשר alive without a project, and it opens the picker (FLOW-960)", async () => {
    rpc.impl = (name) => {
      if (name === "list_review_page") return Promise.resolve({ data: reviewPage([reviewRow("r1", "מחסן הנמל", null)]), error: null });
      if (name === "get_transaction_thread") return Promise.resolve({ data: { transaction_id: "t1", company_id: "c1", notes: [], files: [] }, error: null });
      return Promise.resolve({ data: null, error: null });
    };
    renderWithLine("/review");
    await screen.findByRole("button", { name: "אישור" });
    const entry = await waitFor(() => {
      const found = document.querySelector<HTMLButtonElement>(".ui-review-thread");
      if (found == null) throw new Error("no thread entry");
      return found;
    });
    fireEvent.click(entry);
    const approve = await screen.findByRole("button", { name: "לאשר" });
    // Enabled once the thread is read; the missing project no longer holds it.
    await waitFor(() => { expect(approve).toBeEnabled(); });
    fireEvent.click(approve);
    expect(await screen.findByRole("dialog", { name: "בחירת פרויקט" })).toBeInTheDocument();
    expect(rpc.calls.some((call) => call.name === "approve_review_item")).toBe(false);
  });

  it("אישור without a project opens the picker, says why, and approves nothing (FLOW-960)", async () => {
    rpc.impl = (name) => {
      if (name === "list_review_page") return Promise.resolve({ data: reviewPage([reviewRow("r1", "מחסן הנמל", null)]), error: null });
      return Promise.resolve({ data: null, error: null });
    };
    renderWithLine("/review");
    const approve = await screen.findByRole("button", { name: "אישור" });
    expect(approve).toBeEnabled();
    expect(screen.getByText("חסר פרויקט · אישור יפתח את הבחירה")).toHaveClass("ui-review-bar-hint-missing");
    fireEvent.click(approve);
    expect(await screen.findByRole("dialog", { name: "בחירת פרויקט" })).toBeInTheDocument();
    expect(screen.getByText("בוחרים פרויקט, ואז אפשר לאשר")).toBeInTheDocument();
    expect(rpc.calls.some((call) => call.name === "approve_review_item")).toBe(false);
  });

  it("approving a split card saves every part through one call, and creates no vendor rule", async () => {
    rpc.impl = (name) => {
      if (name === "list_review_page") {
        return Promise.resolve({ data: reviewPage([reviewRow("r1", "ציוד משותף לדוגמה", null, { pnl_role: "shared", share_count: 3, reason: null, category_id: "c1", project_name: null })]), error: null });
      }
      return Promise.resolve({ data: null, error: null });
    };
    renderWithLine("/review");
    fireEvent.click(await screen.findByRole("button", { name: "אישור" }));
    await waitFor(() => {
      expect(rpc.calls.some((call) => call.name === "approve_split_review")).toBe(true);
    });
    // The one call carries the card and its category; the server saves every part and the rest.
    expect(rpc.calls.find((call) => call.name === "approve_split_review")?.args).toEqual({ p_id: "r1", p_category_id: "c1" });
    expect(rpc.calls.some((call) => call.name === "approve_review_item")).toBe(false);
    expect(rpc.calls.some((call) => call.name === "resolve_review" && (call.args as { p_remember?: boolean } | undefined)?.p_remember === true)).toBe(false);
    // No vendor or supplier rule is written from a split approve.
    expect(rpc.calls.some((call) => /rule|vendor|supplier/i.test(call.name))).toBe(false);
  });

  it("the approve toast's ביטול puts the item back on the card", async () => {
    const open = new Set(["r1", "r2"]);
    const rows = [reviewRow("r1", "מחסן הנמל", "p1"), reviewRow("r2", "עגורני החוף", "p2")];
    rpc.impl = (name, args) => {
      const id = (args as { p_id?: string } | undefined)?.p_id ?? "";
      if (name === "list_review_page") return Promise.resolve({ data: reviewPage(rows.filter((row) => open.has(row.id))), error: null });
      if (name === "approve_review_item") { open.delete(id); return Promise.resolve({ data: { ok: true }, error: null }); }
      if (name === "reopen_review") { open.add(id); return Promise.resolve({ data: { ok: true }, error: null }); }
      return Promise.resolve({ data: null, error: null });
    };
    renderWithLine("/review");
    fireEvent.click(await screen.findByRole("button", { name: "אישור" }));
    expect(await screen.findByText("הפריט אושר")).toBeInTheDocument();
    expect(await screen.findByRole("heading", { name: "עגורני החוף" })).toBeInTheDocument();
    fireEvent.click(within(document.querySelector(".ui-toast") as HTMLElement).getByRole("button", { name: "ביטול" }));
    expect(await screen.findByRole("heading", { name: "מחסן הנמל" })).toBeInTheDocument();
    expect(rpc.calls.some((call) => call.name === "reopen_review")).toBe(true);
  });
});