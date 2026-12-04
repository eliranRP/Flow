import { fireEvent, render, screen, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";
import { UnpaidScreen, unpaidFiltered } from "./unpaid-screen";
import { ToastProvider } from "../ui/toast";
import { type UnpaidInvoice } from "../unpaid";
import { InvoiceScreen } from "./invoice-screen";

// --- unpaid-hint.test.tsx

afterEach(() => {
  vi.useRealTimers();
});

describe("Unpaid rows (FLOW-357, FLOW-367)", () => {
  it("shows the age and the mark line on a row, and the row opens the invoice page", () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-10-08T09:00:00Z"));
    renderList(twoRows());
    const one = within(screen.getByRole("link", { name: /לקוח א/ }).closest("li") as HTMLElement);
    expect(one.getByText("פתוחה 37 ימים")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /לקוח א/ })).toHaveAttribute("href", "/unpaid/a");
    const two = screen.getByRole("link", { name: /לקוח ב/ }).closest("li") as HTMLElement;
    expect(within(two).getByText("פתוחה 1 ימים")).toBeInTheDocument();
  });

  it("FLOW-1403: a marked row leaves the list, and with every row marked the page says הכל שולם", () => {
    renderList(twoRows());
    expect(screen.getAllByRole("link")).toHaveLength(2);
    fireEvent.click(screen.getByRole("button", { name: "סימון כשולם: לקוח א" }));
    expect(screen.queryByRole("link", { name: /לקוח א/ })).toBeNull();
    expect(screen.getAllByRole("link")).toHaveLength(1);
    fireEvent.click(screen.getByRole("button", { name: "סימון כשולם: לקוח ב" }));
    expect(screen.queryByRole("list", { name: "חשבוניות פתוחות" })).toBeNull();
    expect(screen.getByText("הכל שולם")).toBeInTheDocument();
  });

  it("FLOW-1403: the mark toast's ביטול brings the row back", () => {
    renderList(twoRows());
    fireEvent.click(screen.getByRole("button", { name: "סימון כשולם: לקוח א" }));
    expect(screen.queryByRole("link", { name: /לקוח א/ })).toBeNull();
    fireEvent.click(within(screen.getByRole("status")).getByRole("button", { name: "ביטול" }));
    expect(screen.getByRole("link", { name: /לקוח א/ })).toBeInTheDocument();
    expect(screen.getAllByRole("link")).toHaveLength(2);
  });

  it("marks an over-30-days row in the signal colour", () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-10-08T09:00:00Z"));
    renderList(twoRows());
    const row = screen.getByRole("link", { name: /לקוח א/ }).closest("li") as HTMLElement;
    expect(row.querySelector(".ui-inv-age")).toHaveAttribute("data-over", "true");
  });
});

describe("FLOW-1416: the open invoices head and rows are neutral and say each thing once", () => {
  it("draws the total and every row's figure in the text colour, with no plus, and no count or overdue line", () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-10-08T09:00:00Z"));
    renderList(twoRows());
    expect(document.querySelectorAll(".ui-income")).toHaveLength(0);
    expect(document.querySelector(".ui-inv-total")?.textContent).not.toContain("+");
    expect(document.querySelector(".ui-inv-list")?.textContent).not.toContain("+");
    expect(screen.queryByText("2 חשבוניות")).toBeNull();
    expect(screen.queryByText(/לגבייה מלקוחות/)).toBeNull();
    expect(screen.queryByText(/פתוחות יותר מ/)).toBeNull();
  });
});

function twoRows(): UnpaidInvoice[] {
  return [
    { id: "a", description: "חשבונית", doc_date: "2026-09-01", customer_name: "לקוח א", project_name: "פרויקט דוגמה", open_gross_agorot: 10_000n, open_net_agorot: 10_000n },
    { id: "b", description: "חשבונית", doc_date: "2026-10-07", customer_name: "לקוח ב", project_name: null, open_gross_agorot: 10_000n, open_net_agorot: 10_000n },
  ];
}

function renderList(sample: UnpaidInvoice[]) {
  render(
    <QueryClientProvider client={new QueryClient()}>
      <MemoryRouter>
        <ToastProvider>
          <UnpaidScreen sample={sample} />
        </ToastProvider>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}
// --- unpaid-document.test.tsx

const invoice = (id: string, name: string, documentUrl: string | null): UnpaidInvoice => ({
  id, description: "חשבונית", doc_date: "2026-09-01", customer_name: name, project_name: null,
  open_gross_agorot: 10_000n, open_net_agorot: 10_000n, document_url: documentUrl,
});

function renderInvoice(sample: UnpaidInvoice[], id: string) {
  render(
    <QueryClientProvider client={new QueryClient()}>
      <MemoryRouter initialEntries={[`/unpaid/${id}`]}>
        <ToastProvider>
          <Routes>
            <Route path="/unpaid/:invoiceId" element={<InvoiceScreen sample={sample} />} />
          </Routes>
        </ToastProvider>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

describe("Invoice page document and mark (FLOW-335, FLOW-367)", () => {
  it("opens SUMIT's document in a new tab, and shows no link for a host that is not SUMIT's", () => {
    renderInvoice([invoice("a", "לקוח א", "https://pay.sumit.co.il/x/1")], "a");
    const link = screen.getByRole("link", { name: /PDF מ־SUMIT/ });
    expect(link.getAttribute("href")).toBe("https://pay.sumit.co.il/x/1");
    expect(link.getAttribute("target")).toBe("_blank");
    expect(link.getAttribute("rel")).toContain("noopener");
  });

  it("shows no document row for an invoice SUMIT has no page for", () => {
    renderInvoice([invoice("b", "לקוח ב", "https://example.com/x")], "b");
    expect(screen.queryByRole("link")).toBeNull();
  });

  it("marks the invoice paid from the page, which then says it is no longer open, and the toast's ביטול brings it back", () => {
    renderInvoice([invoice("a", "לקוח א", null)], "a");
    fireEvent.click(screen.getByRole("button", { name: "סימון כשולם" }));
    expect(screen.getByText("החשבונית כבר לא פתוחה")).toBeInTheDocument();
    expect(screen.getByText("היא סומנה או חוברה לתשלום, ולכן לא נשארה ברשימה.")).toBeInTheDocument();
    fireEvent.click(within(screen.getByRole("status")).getByRole("button", { name: "ביטול" }));
    expect(screen.getByRole("button", { name: "סימון כשולם" })).toBeInTheDocument();
  });
});
// FLOW-1049: the באיחור 30+ filter keeps the invoices open more than 30 days.
describe("unpaidFiltered (FLOW-1049)", () => {
  const row = (id: string, doc_date: string): UnpaidInvoice => ({
    id, description: "חשבונית", doc_date, customer_name: `לקוח ${id}`, project_name: null,
    open_gross_agorot: 10_000n, open_net_agorot: 10_000n,
  });
  const rows = [row("old", "2026-09-01"), row("new", "2026-10-07")];

  it("all keeps every row", () => {
    expect(unpaidFiltered(rows, "all", "2026-10-08").map((item) => item.id)).toEqual(["old", "new"]);
  });

  it("late keeps only the rows over 30 days", () => {
    expect(unpaidFiltered(rows, "late", "2026-10-08").map((item) => item.id)).toEqual(["old"]);
  });

  it("a row exactly 30 days open is not late", () => {
    expect(unpaidFiltered([row("edge", "2026-09-08")], "late", "2026-10-08")).toEqual([]);
  });
});
