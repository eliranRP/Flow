import { QueryClient, QueryClientProvider, useQuery } from "@tanstack/react-query";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { describe, expect, it, vi } from "vitest";
import type { UnpaidRow } from "@flow/shared";
import { UnpaidScreen } from "./unpaid-screen";
import { ToastProvider } from "../ui/toast";

// FLOW-357: the live path (no sample). The toast's ביטול must send the second write, paid: false.
// FLOW-1403: as list_unpaid, the read leaves out a row marked paid.
const db = vi.hoisted(() => ({
  rows: [] as UnpaidRow[],
  marked: new Set<string>(),
  rpcs: [] as Array<{ name: string; args: unknown }>,
  /** A set_invoice_paid answer the test holds back, so the mark can be seen before the write answers. */
  gate: null as Promise<{ data: null; error: { message: string } | null }> | null,
}));

vi.mock("../use-books", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../use-books")>()),
  useUnpaidQuery: () => useQuery({ queryKey: ["unpaid", "off"], queryFn: () => Promise.resolve(db.rows.filter((row) => !db.marked.has(row.id))) }),
}));

vi.mock("../lib/supabase", () => ({
  getSupabase: () => ({
    rpc: (name: string, args: { p_id: string; p_paid: boolean }) => {
      db.rpcs.push({ name, args });
      if (name === "set_invoice_paid" && db.gate != null) return db.gate;
      if (name === "set_invoice_paid") {
        if (args.p_paid) db.marked.add(args.p_id);
        else db.marked.delete(args.p_id);
      }
      return Promise.resolve({ data: null, error: null });
    },
  }),
}));

const invoice = (id: string, name: string): UnpaidRow => ({
  id, description: "חשבונית", doc_date: "2026-09-01", customer_name: name, project_name: null,
  open_gross_agorot: 10_000n, open_net_agorot: 10_000n, currency: "ILS", direction: "income",
});

/** The list row of one invoice (its link carries the customer's name). */
async function rowOf(name: string): Promise<HTMLElement> {
  const link = await screen.findByRole("link", { name: new RegExp(name) });
  return link.closest("li") as HTMLElement;
}

describe("Unpaid mark undo on the live path (FLOW-357, FLOW-367)", () => {
  it("marks from the row, which leaves the list, then the toast's ביטול clears the mark and the row comes back", async () => {
    db.rows = [invoice("a", "לקוח א"), invoice("b", "לקוח ב")];
    db.marked = new Set();
    db.rpcs = [];
    render(
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <MemoryRouter>
          <ToastProvider>
            <UnpaidScreen />
          </ToastProvider>
        </MemoryRouter>
      </QueryClientProvider>,
    );
    fireEvent.click(within(await rowOf("לקוח א")).getByRole("button", { name: /^סימון כשולם/ }));
    const undo = within(await screen.findByRole("status")).getByRole("button", { name: "ביטול" });
    expect(db.rpcs).toEqual([{ name: "set_invoice_paid", args: { p_id: "a", p_paid: true } }]);
    expect(screen.queryByRole("link", { name: /לקוח א/ })).toBeNull();
    expect(screen.getByRole("link", { name: /לקוח ב/ })).toBeInTheDocument();
    fireEvent.click(undo);
    await waitFor(() => { expect(db.rpcs).toHaveLength(2); });
    expect(db.rpcs[1]).toEqual({ name: "set_invoice_paid", args: { p_id: "a", p_paid: false } });
    // The refetch after the clear lists it again.
    expect(await screen.findByRole("link", { name: /לקוח א/ })).toBeInTheDocument();
  });

  it("with every row marked, the page says הכל שולם, and ביטול brings the row back", async () => {
    db.rows = [invoice("a", "לקוח א")];
    db.marked = new Set();
    db.rpcs = [];
    render(
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <MemoryRouter>
          <ToastProvider>
            <UnpaidScreen />
          </ToastProvider>
        </MemoryRouter>
      </QueryClientProvider>,
    );
    fireEvent.click(within(await rowOf("לקוח א")).getByRole("button", { name: /^סימון כשולם/ }));
    expect(await screen.findByText("הכל שולם")).toBeInTheDocument();
    expect(screen.queryByText(/חשבוניות$/)).toBeNull();
    fireEvent.click(within(await screen.findByRole("status")).getByRole("button", { name: "ביטול" }));
    expect(await screen.findByRole("link", { name: /לקוח א/ })).toBeInTheDocument();
    expect(screen.queryByText("הכל שולם")).toBeNull();
  });

  it("sends one write for two taps on the same mark before the row redraws (FLOW-1164)", async () => {
    db.rows = [invoice("a", "לקוח א")];
    db.marked = new Set();
    db.rpcs = [];
    render(
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <MemoryRouter>
          <ToastProvider>
            <UnpaidScreen />
          </ToastProvider>
        </MemoryRouter>
      </QueryClientProvider>,
    );
    const mark = within(await rowOf("לקוח א")).getByRole("button", { name: /^סימון כשולם/ });
    fireEvent.click(mark);
    fireEvent.click(mark);
    await waitFor(() => { expect(screen.queryByRole("link", { name: /לקוח א/ })).toBeNull(); });
    expect(db.rpcs).toEqual([{ name: "set_invoice_paid", args: { p_id: "a", p_paid: true } }]);
  });

  it("takes the row off before set_invoice_paid answers, and a failed mark puts it back with ניסיון חוזר", async () => {
    db.rows = [invoice("a", "לקוח א")];
    db.marked = new Set();
    db.rpcs = [];
    let answer: (result: { data: null; error: { message: string } | null }) => void = () => undefined;
    db.gate = new Promise((resolve) => { answer = resolve; });
    render(
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <MemoryRouter>
          <ToastProvider>
            <UnpaidScreen />
          </ToastProvider>
        </MemoryRouter>
      </QueryClientProvider>,
    );
    fireEvent.click(within(await rowOf("לקוח א")).getByRole("button", { name: /^סימון כשולם/ }));
    // The row leaves at once; the write is still pending.
    await waitFor(() => { expect(screen.queryByRole("link", { name: /לקוח א/ })).toBeNull(); });
    expect(db.rpcs).toEqual([{ name: "set_invoice_paid", args: { p_id: "a", p_paid: true } }]);
    await act(async () => {
      answer({ data: null, error: { message: "Failed to fetch" } });
      await Promise.resolve();
    });
    expect(await screen.findByRole("button", { name: "ניסיון חוזר" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /לקוח א/ })).toBeInTheDocument();
    db.gate = null;
    fireEvent.click(screen.getByRole("button", { name: "ניסיון חוזר" }));
    await waitFor(() => { expect(db.rpcs).toHaveLength(2); });
    expect(db.rpcs[1]).toEqual({ name: "set_invoice_paid", args: { p_id: "a", p_paid: true } });
    await waitFor(() => { expect(screen.queryByRole("link", { name: /לקוח א/ })).toBeNull(); });
  });
});
