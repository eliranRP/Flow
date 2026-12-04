import { type Session } from "@supabase/supabase-js";
import { act, fireEvent, screen, waitFor } from "@testing-library/react";
import { Route, Routes } from "react-router-dom";
import { describe, expect, it, vi } from "vitest";
import { TransactionScreen } from "./flow-screens";
import { renderWithProviders } from "../test-render";

const rpc = vi.hoisted(() => ({
  calls: [] as Array<{ name: string; args: unknown }>,
  impl: (_name: string, _args?: unknown): Promise<{ data: unknown; error: { message: string } | null }> =>
    Promise.resolve({ data: null, error: null }),
}));

const edge = vi.hoisted(() => ({
  invoke: (_name: string, _body?: unknown): Promise<{ data: unknown; error: unknown }> =>
    Promise.resolve({ data: null, error: null }),
}));

const auth = vi.hoisted(() => ({
  handlers: [] as Array<(event: string, session: Session | null) => void>,
  signOuts: 0,
}));

vi.mock("../lib/supabase", () => ({
  getSupabase: () => ({
    auth: {
      onAuthStateChange: (callback: (event: string, session: Session | null) => void) => {
        auth.handlers.push(callback);
        return { data: { subscription: { unsubscribe: () => undefined } } };
      },
      signOut: () => {
        auth.signOuts += 1;
        return Promise.resolve({ error: null });
      },
    },
    rpc: (name: string, args?: unknown) => {
      rpc.calls.push({ name, args });
      return rpc.impl(name, args);
    },
    functions: {
      invoke: (name: string, body?: unknown) => edge.invoke(name, body),
    },
    from: (table: string) => ({
      select: () => ({
        eq: () => ({
          maybeSingle: () => {
            if (table === "connector_connection_status") {
              return Promise.resolve({ data: null, error: null });
            }
            return Promise.resolve({ data: null, error: null });
          },
        }),
      }),
    }),
  }),
}));

const expense = {
  id: "tx",
  description: "מלט",
  direction: "expense",
  doc_date: "2026-09-12",
  amount_gross: -1_180_000n,
  amount_net: -1_000_000n,
  vat_amount: -180_000n,
  vat_status: "assumed",
  source: "sumit",
  project_id: "p1",
  project_name: "חולון",
  category_id: "c1",
  category_name: "חומרים",
  supplier_name: "ספק",
  customer_name: null,
};

function renderTxn(sample: NonNullable<Parameters<typeof TransactionScreen>[0]>["sample"]) {
  return renderWithProviders(<TransactionScreen sample={sample} />);
}

function mockTxnBooks(txn: Record<string, unknown> = {}) {
  rpc.calls.length = 0;
  rpc.impl = (name) => {
    if (name === "get_transaction") {
      return Promise.resolve({
        data: {
          ...expense,
          amount_gross: -1_180_000,
          amount_net: -1_000_000,
          vat_amount: -180_000,
          review_status: "open",
          ...txn,
          paid: false,
          open_gross_agorot: null,
        },
        error: null,
      });
    }
    if (name === "get_dashboard") {
      return Promise.resolve({
        data: {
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
          review_count: 1,
          projects: [
            project("p1", "חולון"),
            project("p2", "וילה"),
          ],
        },
        error: null,
      });
    }
    if (name === "list_categories") {
      return Promise.resolve({
        data: [
          { id: "c1", name: "חומרים", kind: "expense", hidden: false, is_default: false },
          { id: "c2", name: "הובלה", kind: "expense", hidden: false, is_default: false },
        ],
        error: null,
      });
    }
    if (name === "reassign_transaction") return Promise.resolve({ data: "undo-1", error: null });
    return Promise.resolve({ data: null, error: null });
  };
}

function mountTxn() {
  renderWithProviders(
    <Routes>
      <Route path="/transactions/:transactionId" element={<TransactionScreen />} />
    </Routes>,
    { route: "/transactions/tx" },
  );
}

function project(id: string, name: string) {
  return {
    id,
    name,
    status: "active" as const,
    state_label: "פעיל",
    budget_agorot: null,
    income_agorot: 0,
    direct_agorot: 0,
    shared_agorot: 0,
    profit_before_shared_agorot: 0,
    profit_agorot: 0,
  };
}

describe("the pending line's pinned bar (FLOW-1048, V3-Transaction)", () => {
  it("approves in place, toasts with ביטול, and the bar leaves", async () => {
    renderTxn({ ...expense, review_status: "open", review_id: "r1", paid: false, open_gross_agorot: null } as never);
    const bar = screen.getByRole("group", { name: "השורה מחכה לאישור שלך" });
    expect(screen.getByRole("button", { name: "שינוי" })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "אישור" }));
    expect(await screen.findByText("אושר")).toBeInTheDocument();
    expect(bar).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "ביטול" }));
    expect(await screen.findByRole("group", { name: "השורה מחכה לאישור שלך" })).toBeInTheDocument();
  });

  it("opens the line in the queue when it has no review to approve here", () => {
    renderTxn({ ...expense, review_status: "open", review_id: "r1", category_id: null, paid: false, open_gross_agorot: null } as never);
    expect(screen.getByRole("link", { name: "אישור" })).toHaveAttribute("href", "/review?item=r1&from=all");
  });

  it("shows no bar on an approved line", () => {
    renderTxn({ ...expense, review_status: "approved", paid: false, open_gross_agorot: null } as never);
    expect(screen.queryByRole("group", { name: "השורה מחכה לאישור שלך" })).toBeNull();
  });
});

describe("transaction status chips", () => {
  it("shows a queued expense as waiting and an unpaid invoice as לא התקבל (FLOW-1417)", () => {
    const { unmount } = renderTxn({ ...expense, review_status: "open", paid: false, open_gross_agorot: null });
    expect(screen.getByText("ממתין לאישור")).toBeInTheDocument();
    expect(screen.queryByText("לגבייה")).not.toBeInTheDocument();
    expect(screen.queryByText("שולם")).not.toBeInTheDocument();
    unmount();

    renderTxn({
      ...expense,
      direction: "income",
      review_status: "approved",
      paid: false,
      open_gross_agorot: 500_000n,
      customer_name: "לקוח",
      supplier_name: null,
    });
    expect(screen.getByText("לא התקבל")).toBeInTheDocument();
    expect(screen.queryByText("מאושר")).not.toBeInTheDocument();
    expect(screen.queryByText("לגבייה")).not.toBeInTheDocument();
  });

  it("puts the VAT on the amount's line with no minus, and no empty invoice row (FLOW-339)", () => {
    renderTxn(expense);
    expect(screen.getByText("12/09/2026", { exact: false })).toBeInTheDocument();
    expect(screen.getByText("לפני מע״מ").closest("p")).toHaveTextContent("לפני מע״מ · מע״מ (משוער) ₪1,800");
    expect(screen.queryByText(/−₪1,800/)).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "חשבונית ותשלום" })).not.toBeInTheDocument();
    // FLOW-322: no document row or hint promises what the detail does not show (an invoice number, the bank line).
    expect(screen.queryByText(/מספר חשבונית|שורת הבנק/)).not.toBeInTheDocument();
  });

  it("names a document's VAT without a status word", () => {
    renderTxn({ ...expense, vat_status: "source" });
    expect(screen.getByText("לפני מע״מ").closest("p")).toHaveTextContent("לפני מע״מ · מע״מ ₪1,800");
    expect(screen.queryByText(/לפי המסמך/)).not.toBeInTheDocument();
  });

  it("hides the VAT amount when a shekel line has no VAT", () => {
    renderTxn({ ...expense, amount_gross: -1_000_000n, vat_amount: 0n, vat_status: "source" });
    expect(screen.getByText("לפני מע״מ").closest("p")).toHaveTextContent("לפני מע״מ");
  });

  it("hides VAT and invoice rows for a USD expense", () => {
    renderTxn({
      ...expense,
      currency: "USD",
      amount_gross: -125_000n,
      amount_net: -125_000n,
      vat_amount: 0n,
      vat_status: "source",
    });
    expect(screen.getByText("−$1,250")).toBeInTheDocument();
    expect(screen.queryByText("לפני מע״מ")).not.toBeInTheDocument();
    expect(screen.queryByText(/^מע״מ /)).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "חשבונית ותשלום" })).not.toBeInTheDocument();
  });

  it("shows a dollar detail in dollars", () => {
    renderTxn({
      ...expense,
      direction: "income",
      amount_gross: 1234n,
      amount_net: 1234n,
      vat_amount: 0n,
      currency: "USD",
      review_status: null,
      paid: null,
      open_gross_agorot: null,
      customer_name: "לקוח",
      supplier_name: null,
    });
    // The cents sit in their own span, drawn smaller; the figure still reads as one text.
    expect(screen.getByText((_, node) => node?.tagName === "BDI" && node.textContent === "+$12.34")).toBeInTheDocument();
  });

  it("draws an income credit with its minus, not a plus, as its row does (decision 0181)", () => {
    renderTxn({
      ...expense,
      direction: "income",
      amount_gross: -50000n,
      amount_net: -50000n,
      vat_amount: 0n,
      review_status: null,
      paid: null,
      open_gross_agorot: null,
      customer_name: "לקוח",
      supplier_name: null,
    });
    const figure = screen.getByText((_, node) => node?.tagName === "BDI" && node.textContent === "−₪500");
    expect(figure).not.toHaveClass("ui-income");
  });

  it("draws no status chip when the review and payment are unknown", () => {
    renderTxn({ ...expense, review_status: null, paid: null, open_gross_agorot: null });
    expect(screen.queryByText("ממתין לאישור")).not.toBeInTheDocument();
    expect(screen.queryByText("מאושר")).not.toBeInTheDocument();
    expect(screen.queryByText("לגבייה")).not.toBeInTheDocument();
    expect(screen.queryByText("שולם")).not.toBeInTheDocument();
  });
});

describe("transaction reassignment", () => {
  it("saves through reassign_transaction and invalidates the books", async () => {
    mockTxnBooks();
    mountTxn();
    expect(await screen.findByRole("button", { name: /חולון/ })).toBeInTheDocument();
    // FLOW-320: each row opens its own picker, and a pick closes the sheet.
    fireEvent.click(screen.getByRole("button", { name: /חולון/ }));
    fireEvent.click(await screen.findByRole("radio", { name: "וילה" }));
    fireEvent.click(screen.getByRole("button", { name: "שמירה" }));
    await waitFor(() => {
      expect(rpc.calls.some((call) => call.name === "reassign_transaction")).toBe(true);
    });
    await waitFor(() => {
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    });
    fireEvent.click(await screen.findByRole("button", { name: /חומרים/ }));
    fireEvent.click(await screen.findByRole("radio", { name: "הובלה" }));
    fireEvent.click(screen.getByRole("button", { name: "שמירה" }));
    await waitFor(() => {
      const saved = rpc.calls.filter((call) => call.name === "reassign_transaction");
      expect(saved.at(-1)?.args).toEqual({ p_id: "tx", p_project_id: "p2", p_category_id: "c2" });
    });
    expect(screen.queryByRole("button", { name: "שמירה ואישור" })).not.toBeInTheDocument();
    expect(rpc.calls.filter((call) => call.name === "get_transaction").length).toBeGreaterThan(1);
    expect(await screen.findByText("השיוך נשמר")).toBeInTheDocument();
  });
});

describe("transaction detail pickers (FLOW-320)", () => {
  it("opens the project row on the project picker and returns focus to it on חזרה", async () => {
    mockTxnBooks();
    mountTxn();
    const row = await screen.findByRole("button", { name: /חולון/ });
    row.focus();
    fireEvent.click(row);
    expect(await screen.findByRole("dialog", { name: "בחירת פרויקט" })).toBeInTheDocument();
    expect(screen.queryByRole("heading", { name: "שינוי שיוך" })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "חזרה" }));
    await waitFor(() => {
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    });
    await waitFor(() => {
      expect(row).toHaveFocus();
    }, { timeout: 2000 });
    expect(rpc.calls.some((call) => call.name === "reassign_transaction")).toBe(false);
  });

  it("opens the category row on the category picker and returns focus to it on Escape", async () => {
    mockTxnBooks();
    mountTxn();
    const row = await screen.findByRole("button", { name: /חומרים/ });
    row.focus();
    fireEvent.click(row);
    const dialog = await screen.findByRole("dialog", { name: "בחירת קטגוריה" });
    expect(screen.queryByRole("heading", { name: "שינוי שיוך" })).not.toBeInTheDocument();
    fireEvent.keyDown(dialog, { key: "Escape" });
    await waitFor(() => {
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    });
    await waitFor(() => {
      expect(row).toHaveFocus();
    }, { timeout: 2000 });
  });

  it("closes a picker on Back with no stop at the summary", async () => {
    mockTxnBooks();
    mountTxn();
    fireEvent.click(await screen.findByRole("button", { name: /חומרים/ }));
    expect(await screen.findByRole("dialog", { name: "בחירת קטגוריה" })).toBeInTheDocument();
    await act(async () => {
      window.dispatchEvent(new PopStateEvent("popstate"));
      await Promise.resolve();
    });
    await waitFor(() => {
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    });
    expect(screen.queryByRole("heading", { name: "שינוי שיוך" })).not.toBeInTheDocument();
  });

  it("re-files the category in two taps and returns focus to the row", async () => {
    mockTxnBooks();
    mountTxn();
    const row = await screen.findByRole("button", { name: /חומרים/ });
    row.focus();
    fireEvent.click(row);
    fireEvent.click(await screen.findByRole("radio", { name: "הובלה" }));
    fireEvent.click(screen.getByRole("button", { name: "שמירה" }));
    await waitFor(() => {
      expect(rpc.calls.find((call) => call.name === "reassign_transaction")?.args).toEqual({ p_id: "tx", p_project_id: "p1", p_category_id: "c2" });
    });
    await waitFor(() => {
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    });
    await waitFor(() => {
      expect(screen.getByRole("button", { name: /הובלה/ })).toHaveFocus();
    }, { timeout: 2000 });
  });

  it("stops at the summary when a project pick still needs a category", async () => {
    mockTxnBooks({ category_id: null, category_name: null });
    mountTxn();
    fireEvent.click(await screen.findByRole("button", { name: /חולון/ }));
    fireEvent.click(await screen.findByRole("radio", { name: "וילה" }));
    fireEvent.click(screen.getByRole("button", { name: "שמירה" }));
    expect(await screen.findByRole("heading", { name: "שינוי שיוך" })).toBeInTheDocument();
    expect(screen.getByText("בחרו קטגוריה.")).toBeInTheDocument();
    expect(rpc.calls.some((call) => call.name === "reassign_transaction")).toBe(false);
  });
});

