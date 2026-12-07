// vitest-css: these queries rely on the app's CSS hiding elements.
import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import type { ReactNode } from "react";
import { Route, Routes } from "react-router-dom";
import { describe, expect, it, vi } from "vitest";
import { oneLoanStore, sampleLoanStore, twoFlaggedNoteStore } from "../dev/loan-detail-sample";
import { renderWithProviders } from "../test-render";
import { RolePreview, ViewerPreview } from "../use-is-viewer";
import { LoanDetailScreen } from "./loan-detail-screen";
import type { MemoryLoanStore } from "./loan-detail-store";

// FLOW-106 B. The loan page on a memory store: the project sheet (moved here from the list,
// FLOW-119), refusals, and the viewer's static rows. FLOW-139c: the cards and the payments page.

// FLOW-139c: the loan page is one page of cards; every payment is on /loans/:id/payments.
function renderLoan(store: MemoryLoanStore, loanId: string, wrap: (ui: ReactNode) => ReactNode = (ui) => ui, path = "") {
  return renderWithProviders(
    <Routes>
      <Route path="/loans/:loanId" element={wrap(<LoanDetailScreen store={store} today="2026-10-09" />)} />
      <Route path="/loans/:loanId/payments" element={wrap(<LoanDetailScreen store={store} today="2026-10-09" view="payments" />)} />
      <Route path="/loans" element={<p>רשימת ההלוואות</p>} />
    </Routes>,
    { route: `/loans/${loanId}${path === "" ? "" : `/${path}`}` },
  );
}

function toast(text: string | RegExp) {
  return screen.getAllByRole("status", { hidden: true }).find((node) => (typeof text === "string" ? node.textContent.includes(text) : text.test(node.textContent)));
}

describe("loan page: project (FLOW-119 on the loan page)", () => {
  it("moves the loan to another project, then ביטול puts it back", async () => {
    const store = sampleLoanStore();
    renderLoan(store, "loan-mortgage");
    fireEvent.click(screen.getByRole("button", { name: /^פרויקט שיפוץ דוגמה 12/ }));
    expect(screen.getByRole("radio", { name: /^שיפוץ דוגמה 12/ })).toHaveAttribute("aria-checked", "true");
    fireEvent.click(screen.getByRole("radio", { name: /^בית דוגמה 9/ }));
    await waitFor(() => { expect(toast("ההלוואה שויכה לפרויקט")).toBeDefined(); });
    await waitFor(() => { expect(screen.queryByRole("dialog", { name: "פרויקט" })).not.toBeInTheDocument(); });
    expect(screen.getByRole("button", { name: /^פרויקט בית דוגמה 9/ })).toBeInTheDocument();
    const undo = within(toast("ההלוואה שויכה לפרויקט") as HTMLElement).getByRole("button", { name: "ביטול", hidden: true });
    fireEvent.click(undo);
    await waitFor(() => { expect(screen.getByRole("button", { name: /^פרויקט שיפוץ דוגמה 12/ })).toBeInTheDocument(); });
  });

  it("clears the project with ללא פרויקט", async () => {
    const store = sampleLoanStore();
    renderLoan(store, "loan-mortgage");
    fireEvent.click(screen.getByRole("button", { name: /^פרויקט שיפוץ דוגמה 12/ }));
    fireEvent.click(screen.getByRole("radio", { name: "ללא פרויקט" }));
    await waitFor(() => { expect(toast("ההלוואה הוסרה מהפרויקט")).toBeDefined(); });
    expect(store.read("loan-mortgage")).toMatchObject({ phase: "ready", bundle: { loan: { projectId: null } } });
  });

  it("closes without a write on the checked row", async () => {
    const store = sampleLoanStore();
    const update = vi.spyOn(store, "update");
    renderLoan(store, "loan-mortgage");
    fireEvent.click(screen.getByRole("button", { name: /^פרויקט שיפוץ דוגמה 12/ }));
    fireEvent.click(screen.getByRole("radio", { name: /^שיפוץ דוגמה 12/ }));
    await waitFor(() => { expect(screen.queryByRole("dialog", { name: "פרויקט" })).not.toBeInTheDocument(); });
    expect(update).not.toHaveBeenCalled();
  });

  it("keeps the sheet and names a permission refusal", async () => {
    const store = sampleLoanStore({ refuse: { update: "forbidden" } });
    renderLoan(store, "loan-mortgage");
    fireEvent.click(screen.getByRole("button", { name: /^פרויקט שיפוץ דוגמה 12/ }));
    fireEvent.click(screen.getByRole("radio", { name: /^בית דוגמה 9/ }));
    await waitFor(() => { expect(toast("אין הרשאה לעדכן הלוואה.")).toBeDefined(); });
    expect(screen.getByRole("dialog", { name: "פרויקט" })).toBeInTheDocument();
    expect(screen.getByRole("radio", { name: /^שיפוץ דוגמה 12/ })).toHaveAttribute("aria-checked", "true");
  });

  it("says the project is gone when its foreign key fails (23503)", async () => {
    const store = sampleLoanStore();
    vi.spyOn(store, "update").mockRejectedValueOnce(Object.assign(new Error("fk"), { code: "23503" }));
    renderLoan(store, "loan-mortgage");
    fireEvent.click(screen.getByRole("button", { name: /^פרויקט שיפוץ דוגמה 12/ }));
    fireEvent.click(screen.getByRole("radio", { name: /^בית דוגמה 9/ }));
    await waitFor(() => { expect(toast("הפרויקט לא נמצא.")).toBeDefined(); });
    expect(screen.getByRole("dialog", { name: "פרויקט" })).toBeInTheDocument();
  });

  it("waits for the save: other rows are disabled and Escape does not close", async () => {
    const store = sampleLoanStore();
    let release: () => void = () => undefined;
    const hold = new Promise<void>((resolve) => { release = resolve; });
    const real = store.update;
    vi.spyOn(store, "update").mockImplementation(async (id, patch) => { await hold; await real(id, patch); });
    renderLoan(store, "loan-mortgage");
    fireEvent.click(screen.getByRole("button", { name: /^פרויקט שיפוץ דוגמה 12/ }));
    fireEvent.click(screen.getByRole("radio", { name: /^בית דוגמה 9/ }));
    await waitFor(() => { expect(screen.getByRole("radio", { name: "ללא פרויקט" })).toHaveAttribute("aria-disabled", "true"); });
    fireEvent.keyDown(document, { key: "Escape" });
    await act(async () => { await new Promise((resolve) => { setTimeout(resolve, 50); }); });
    expect(screen.getByRole("dialog", { name: "פרויקט" })).toBeInTheDocument();
    await act(async () => { release(); await Promise.resolve(); });
    await waitFor(() => { expect(screen.queryByRole("dialog", { name: "פרויקט" })).not.toBeInTheDocument(); });
  });
});

describe("loan page: states and the viewer", () => {
  it("shows a viewer static rows with no sheets and no delete", () => {
    renderLoan(sampleLoanStore(), "loan-bridge", (ui) => <ViewerPreview>{ui}</ViewerPreview>);
    expect(screen.getByRole("heading", { name: "הלוואת גישור" })).toBeInTheDocument();
    expect(screen.getByText("בית דוגמה 9")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /^פרויקט/ })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /^סטטוס/ })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "מחיקת ההלוואה" })).not.toBeInTheDocument();
  });

  it("leads a paid-off loan with how it ended, and החזרה לפעילות brings it back with ביטול (FLOW-138, FLOW-962)", async () => {
    renderLoan(sampleLoanStore(), "loan-old", undefined, "");
    const head = screen.getByRole("region", { name: "ההלוואה נסגרה" });
    expect(head).toHaveTextContent(/נסגרה · נפרעה במלואה · \d\d\/\d\d\/\d{4}/);
    expect(screen.queryByText("יתרה היום")).not.toBeInTheDocument();
    expect(screen.queryByText(/^התשלום הבא/)).not.toBeInTheDocument();
    // The status only reads now.
    expect(screen.queryByRole("button", { name: /^סטטוס/ })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "החזרה לפעילות" }));
    await waitFor(() => { expect(screen.getByText("יתרה היום")).toBeInTheDocument(); });
    expect(toast("ההלוואה חזרה לפעילות")).toBeDefined();
    expect(screen.getByRole("button", { name: "סגירת ההלוואה" })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "ביטול" }));
    await waitFor(() => { expect(screen.getByRole("region", { name: "ההלוואה נסגרה" })).toBeInTheDocument(); });
  });

  it("closes a loan for a refinance on today, under the header with a 5s ביטול (FLOW-962)", async () => {
    const store = sampleLoanStore();
    renderLoan(store, "loan-bridge");
    fireEvent.click(screen.getByRole("button", { name: "סגירת ההלוואה" }));
    const sheet = screen.getByRole("dialog", { name: /^סגירת הלוואת גישור/ });
    expect(within(sheet).getByRole("radio", { name: /נפרעה במלואה/ })).toHaveAttribute("aria-checked", "true");
    fireEvent.click(within(sheet).getByRole("radio", { name: /מימון מחדש/ }));
    expect(within(sheet).getByRole("button", { name: /תאריך הסגירה/ })).toHaveTextContent("09/10/2026");
    expect(sheet).toHaveTextContent("תעבור לנסגרו.");
    fireEvent.click(within(sheet).getByRole("button", { name: "סגירת ההלוואה" }));
    await waitFor(() => { expect(screen.getByRole("region", { name: "ההלוואה נסגרה" })).toHaveTextContent("נסגרה · מימון מחדש · 09/10/2026"); });
    const done = toast("הלוואת גישור נסגרה · מימון מחדש");
    expect(done).toBeDefined();
    expect(store.read("loan-bridge")).toMatchObject({ bundle: { loan: { status: "closed", closedOn: "2026-10-09" } } });
    fireEvent.click(screen.getByRole("button", { name: "ביטול" }));
    await waitFor(() => { expect(store.read("loan-bridge")).toMatchObject({ bundle: { loan: { status: "open", closedOn: null } } }); });
  });

  it("says what happened on a failed read, with נסו שוב and צריך עזרה? (FLOW-962)", () => {
    renderLoan(oneLoanStore("loan-mortgage", { phase: "error" }), "loan-mortgage");
    const failed = screen.getByRole("alert");
    expect(within(failed).getByRole("heading", { name: "ההלוואה לא נטענה" })).toBeInTheDocument();
    expect(within(failed).getByRole("button", { name: "נסו שוב" })).toBeInTheDocument();
    expect(within(failed).getByRole("link", { name: "צריך עזרה?" })).toHaveAttribute("href", "/help");
  });

  it("says which moment the figures are from when offline (FLOW-962)", () => {
    renderWithProviders(
      <Routes>
        <Route path="/loans/:loanId" element={<LoanDetailScreen store={sampleLoanStore()} today="2026-10-09" offlineSince={Date.UTC(2026, 9, 9, 6, 41)} />} />
      </Routes>,
      { route: "/loans/loan-mortgage" },
    );
    expect(screen.getAllByRole("status", { hidden: true }).find((node) => node.classList.contains("ui-page-offline"))).toHaveTextContent("אין חיבור · מוצג המצב מ־09:41");
  });

  it("shows not found with a way back to the list", () => {
    renderLoan(sampleLoanStore(), "no-such-loan");
    expect(screen.getByText("ההלוואה לא נמצאה")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("link", { name: "לרשימת ההלוואות" }));
    expect(screen.getByText("רשימת ההלוואות")).toBeInTheDocument();
  });

  it("links a refinance to the new loan, which the closed head names and opens (FLOW-962)", async () => {
    const store = sampleLoanStore();
    renderLoan(store, "loan-bridge");
    fireEvent.click(screen.getByRole("button", { name: "סגירת ההלוואה" }));
    fireEvent.click(within(screen.getByRole("dialog", { name: /^סגירת הלוואת גישור/ })).getByRole("radio", { name: /מימון מחדש/ }));
    fireEvent.click(screen.getByRole("button", { name: /ההלוואה החדשה · לא חובה/ }));
    fireEvent.click(within(screen.getByRole("dialog", { name: "ההלוואה החדשה" })).getByRole("radio", { name: "משכנתא דוגמה" }));
    const sheet = screen.getByRole("dialog", { name: /^סגירת הלוואת גישור/ });
    expect(within(sheet).getByRole("button", { name: /ההלוואה החדשה · לא חובה/ })).toHaveTextContent("משכנתא דוגמה");
    fireEvent.click(within(sheet).getByRole("button", { name: "סגירת ההלוואה" }));
    await waitFor(() => { expect(store.read("loan-bridge")).toMatchObject({ bundle: { loan: { status: "closed", refinancedIntoId: "loan-mortgage" } } }); });
    const link = within(screen.getByRole("region", { name: "ההלוואה נסגרה" })).getByRole("link", { name: /משכנתא דוגמה/ });
    expect(link).toHaveAttribute("href", "/loans/loan-mortgage");
    // Reopening clears the link with the status.
    fireEvent.click(screen.getByRole("button", { name: "החזרה לפעילות" }));
    await waitFor(() => { expect(store.read("loan-bridge")).toMatchObject({ bundle: { loan: { status: "open", refinancedIntoId: null } } }); });
  });

  it("draws neither the link nor its way in while the linked loan is not in the list yet (FLOW-962)", async () => {
    const store = sampleLoanStore();
    await store.update("loan-closed", { refinancedIntoId: "loan-not-listed" });
    renderLoan(store, "loan-closed");
    const head = screen.getByRole("region", { name: "ההלוואה נסגרה" });
    expect(within(head).queryByRole("link")).not.toBeInTheDocument();
    expect(within(head).queryByRole("button", { name: "קישור להלוואה החדשה" })).not.toBeInTheDocument();
  });

  it("keeps a close refused for a later payment inside the close sheet, under its date", async () => {
    const store = sampleLoanStore();
    vi.spyOn(store, "update").mockRejectedValueOnce(new Error("loan_payments_after_close"));
    renderLoan(store, "loan-bridge");
    fireEvent.click(screen.getByRole("button", { name: "סגירת ההלוואה" }));
    const sheet = screen.getByRole("dialog", { name: /^סגירת הלוואת גישור/ });
    fireEvent.click(within(sheet).getByRole("button", { name: /תאריך הסגירה/ }));
    expect(screen.getByRole("dialog", { name: "תאריך הסגירה" })).toHaveTextContent("התשלום האחרון שויך ב־01/10/2026. אי אפשר לבחור יום לפניו.");
    fireEvent.click(within(screen.getByRole("dialog", { name: "תאריך הסגירה" })).getByRole("button", { name: "בחירה" }));
    fireEvent.click(within(sheet).getByRole("button", { name: "סגירת ההלוואה" }));
    await waitFor(() => {
      expect(screen.getByRole("dialog", { name: /^סגירת הלוואת גישור/ })).toHaveTextContent("יש תשלום משויך אחרי התאריך הזה. בחרו תאריך מאוחר יותר.");
    });
  });

  it("shows payment amounts without a minus (DESIGN-RULES §3.7)", () => {
    renderLoan(sampleLoanStore(), "loan-mortgage");
    const [row] = screen.getAllByRole("link", { name: /\$5,240$/ });
    expect(row?.textContent).not.toMatch(/[-−]/);
  });

  it("checks the default row when the loan names the keyed category itself", async () => {
    const store = sampleLoanStore();
    await store.update("loan-mortgage", { categoryIds: { interest: "cat-interest" } });
    renderLoan(store, "loan-mortgage");
    fireEvent.click(screen.getByRole("button", { name: /^ריבית נספרת ברווח/ }));
    expect(screen.getByRole("radio", { name: "ברירת מחדל · ריבית" })).toHaveAttribute("aria-checked", "true");
  });
});

function firstBack(): HTMLElement {
  const [button] = screen.getAllByRole("button", { name: /^חזרה/ });
  if (button == null) throw new Error("no Back button");
  return button;
}

describe("loan page: what it leads with (FLOW-139c)", () => {
  it("leads an amortizing loan with its balance, what was paid, the next payment and the last three payments", () => {
    renderLoan(sampleLoanStore(), "loan-mortgage", undefined, "");
    expect(screen.getByText("יתרה היום")).toBeInTheDocument();
    expect(screen.getByText(/^נפרע \$[\d,]+ מתוך \$240,000 · לתשלום עד \d{4}$/)).toBeInTheDocument();
    const paid = screen.getByRole("region", { name: "שולם" });
    const next = screen.getByRole("region", { name: "התשלום הבא" });
    // FLOW-1046 (V3-Loan): the next payment comes first, then the paid card; it opens the payments on הבאים.
    expect(next.compareDocumentPosition(paid) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(within(next).getByRole("link")).toHaveAttribute("href", "/loans/loan-mortgage/payments?tab=upcoming");
    expect(within(paid).getByText("שולם מאז 01/2025")).toBeInTheDocument();
    expect(within(next).getByText(/^התשלום הבא · 01\/11$/)).toBeInTheDocument();
    expect(within(next).getByText(/^קרן \$[\d,]+ · ריבית \$[\d,]+ · נאמנות \$363$/)).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "3 התשלומים האחרונים" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "כל התשלומים" })).toHaveAttribute("href", "/loans/loan-mortgage/payments");
  });

  it("counts the principal since the start as the original less the balance, and switches to this year", () => {
    renderLoan(sampleLoanStore(), "loan-mortgage", undefined, "");
    const paid = screen.getByRole("region", { name: "שולם" });
    expect(within(paid).getByRole("button", { name: /^קרן מקטינה את החוב/ })).toHaveTextContent("$63,500");
    fireEvent.click(within(paid).getByRole("radio", { name: "2026" }));
    expect(within(paid).getByText("שולם ב־2026")).toBeInTheDocument();
    // FLOW-1407: the card has no interest footnote.
    expect(within(paid).queryByText(/עלתה/)).toBeNull();
  });

  it("opens the part's category sheet from its שולם row", async () => {
    renderLoan(sampleLoanStore(), "loan-mortgage", undefined, "");
    fireEvent.click(screen.getByRole("button", { name: /^ריבית נספרת ברווח/ }));
    expect(await screen.findByRole("dialog", { name: "ריבית" })).toBeInTheDocument();
  });

  it("opens the rate sheet from a rate change row, and the ריבית row for a new rate", async () => {
    const store = sampleLoanStore();
    await store.saveRate({ id: "loan-bridge" }, { effectiveDate: "2026-09-01", annualRatePpm: 112_500 });
    renderLoan(store, "loan-bridge", undefined, "");
    expect(screen.getByRole("heading", { name: "שינויי ריבית" })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /^מ־01\/09\/2026/ }));
    const sheet = await screen.findByRole("dialog", { name: "שינוי ריבית" });
    // A change opens on its own day, which is past: the line counts the payments since and keeps them.
    expect(within(sheet).getByRole("radio", { name: /מתאריך…/ })).toHaveAttribute("aria-checked", "true");
    expect(within(sheet).getByRole("button", { name: /^מתאריך/ })).toHaveTextContent("01/09/2026");
    expect(sheet).toHaveTextContent("2 תשלומים שויכו מאז 01/09/2026, והם נשארים כפי שהם.");
  });

  it("asks מתי השינוי חל on a new rate, from today by default, and saves on that day (FLOW-962)", async () => {
    const store = sampleLoanStore();
    renderLoan(store, "loan-mortgage");
    fireEvent.click(screen.getByRole("button", { name: /^ריבית \d/ }));
    const sheet = await screen.findByRole("dialog", { name: "קביעת ריבית" });
    expect(within(sheet).getByRole("radio", { name: /מהיום/ })).toHaveAttribute("aria-checked", "true");
    expect(within(sheet).queryByRole("button", { name: /^מתאריך/ })).not.toBeInTheDocument();
    expect(sheet).toHaveTextContent(/התשלום הבא, \d\d\/\d\d, יחושב לפי הריבית החדשה\./);
    fireEvent.change(within(sheet).getByLabelText("ריבית שנתית"), { target: { value: "7" } });
    fireEvent.click(within(sheet).getByRole("button", { name: "שמירת הריבית" }));
    await waitFor(() => { expect(toast("הריבית עודכנה")).toBeDefined(); });
    expect(store.read("loan-mortgage")).toMatchObject({ bundle: { loan: { rates: [{ effectiveDate: "2026-10-09", annualRatePpm: 70_000 }] } } });
  });

  it("leaves out a part at $0, and leads the bridge loan with its interest (design r1)", () => {
    const { container } = renderLoan(sampleLoanStore(), "loan-bridge", undefined, "");
    expect(container.querySelector(".ui-loan-next-card")).toHaveTextContent("$1,837.50");
    expect(screen.getByRole("button", { name: /^ריבית נספרת ברווח/ })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /^קרן/ })).not.toBeInTheDocument();
    expect(screen.getByText(/^ריבית בלבד: הקרן \(\$210,000\) תיפרע בסוף, 01\/2027$/)).toBeInTheDocument();
  });

  it("shows whole dollars when the loan pays whole dollars, cents when it pays cents", () => {
    const { container } = renderLoan(sampleLoanStore(), "loan-mortgage", undefined, "");
    const text = container.querySelector(".ui-loan-next-card")?.textContent ?? "";
    expect(text).toContain("$5,240");
    expect(text).not.toMatch(/\.\d\d/);
  });

  it("has no next payment for a demand loan, and says the balance is the principal", () => {
    renderLoan(sampleLoanStore(), "loan-partner", undefined, "");
    expect(screen.queryByText(/^התשלום הבא/)).not.toBeInTheDocument();
    expect(screen.getByText("יתרת קרן")).toBeInTheDocument();
  });
});

describe("loan page: all payments (FLOW-139c)", () => {
  it("lists every payment by year, newest year first, with the count and the total", () => {
    renderLoan(sampleLoanStore(), "loan-mortgage", undefined, "payments");
    expect(screen.getByRole("heading", { level: 1, name: "תשלומים" })).toBeInTheDocument();
    expect(screen.getByText("22 תשלומים מאז 01/2025 · שיפוץ דוגמה 12")).toBeInTheDocument();
    const years = screen.getAllByRole("heading", { level: 2 }).map((node) => node.textContent);
    expect(years).toEqual(["2026", "2025"]);
    expect(screen.getByText("10 · $52,400")).toBeInTheDocument();
    expect(screen.getAllByRole("link", { name: /\$5,240$/ })).toHaveLength(22);
  });

  it("opens a payment's transaction, and steps Back to the loan page", async () => {
    renderLoan(sampleLoanStore(), "loan-mortgage", undefined, "payments");
    expect(screen.getAllByRole("link", { name: /\$5,240$/ })[0]).toHaveAttribute("href", expect.stringMatching(/^\/transactions\/txn-2026-10/));
    fireEvent.click(firstBack());
    expect(await screen.findByText("יתרה היום")).toBeInTheDocument();
  });

  it("leaves the principal out of an interest-only payment's split", () => {
    renderLoan(sampleLoanStore(), "loan-bridge", undefined, "payments");
    const rows = screen.getAllByRole("link");
    expect(rows.some((row) => row.textContent.includes("קרן"))).toBe(false);
    expect(rows.some((row) => row.textContent.includes("ריבית $"))).toBe(true);
  });
});

describe("loan page v3 (FLOW-1046)", () => {
  it("opens the close sheet from ⋯ in the band, and the close undoes with ביטול", async () => {
    const store = sampleLoanStore();
    renderLoan(store, "loan-bridge");
    fireEvent.click(screen.getAllByRole("button", { name: "פעולות להלוואה" })[0] as HTMLElement);
    const sheet = screen.getByRole("dialog", { name: /^סגירת הלוואת גישור/ });
    fireEvent.click(within(sheet).getByRole("button", { name: "סגירת ההלוואה" }));
    await waitFor(() => { expect(store.read("loan-bridge")).toMatchObject({ bundle: { loan: { status: "paid_off" } } }); });
    expect(toast("הלוואת גישור נסגרה")).toBeDefined();
    fireEvent.click(screen.getByRole("button", { name: "ביטול" }));
    await waitFor(() => { expect(store.read("loan-bridge")).toMatchObject({ bundle: { loan: { status: "open", closedOn: null } } }); });
  });

  it("confirms a loan's flagged payments on the server after a confirm sheet, and the card leaves with no ביטול (FLOW-1423)", async () => {
    const store = sampleLoanStore();
    renderLoan(store, "loan-note");
    const card = screen.getByRole("region", { name: "ממתין לבדיקה" });
    expect(within(card).getByRole("link", { name: "עריכה" })).toHaveAttribute("href", "/transactions/txn-n2");
    fireEvent.click(await within(card).findByRole("button", { name: "הפרטים נכונים" }));
    const sheet = screen.getByRole("dialog", { name: "הפרטים נכונים?" });
    expect(within(sheet).getByText("שטר דוגמה")).toBeInTheDocument();
    expect(within(sheet).getByText("התשלום ייכנס לדוחות כפי שמולא. אפשר לשנות כל תשלום גם אחר כך, מהתנועה שלו.")).toBeInTheDocument();
    fireEvent.click(within(sheet).getByRole("button", { name: "אישור התשלומים" }));
    await waitFor(() => { expect(screen.queryByRole("region", { name: "ממתין לבדיקה" })).not.toBeInTheDocument(); });
    await waitFor(() => { expect(screen.queryByRole("dialog", { name: "הפרטים נכונים?" })).not.toBeInTheDocument(); });
    const done = toast("התשלום אושר") as HTMLElement;
    expect(within(done).queryByRole("button", { name: "ביטול", hidden: true })).toBeNull();
    // The loans list reads the same store: its check:loan-note card goes with it.
    expect(store.rows().find((row) => row.id === "loan-note")?.flaggedParts).toBe(0);
  });

  it("writes nothing when the confirm sheet is closed with ביטול", async () => {
    const store = sampleLoanStore();
    const confirm = vi.spyOn(store, "confirmReview");
    renderLoan(store, "loan-note");
    fireEvent.click(await screen.findByRole("button", { name: "הפרטים נכונים" }));
    fireEvent.click(within(screen.getByRole("dialog", { name: "הפרטים נכונים?" })).getByRole("button", { name: "ביטול" }));
    expect(confirm).not.toHaveBeenCalled();
    expect(screen.getByRole("region", { name: "ממתין לבדיקה" })).toBeInTheDocument();
  });

  it("offers עריכה only when the server can clear none of the flagged payments (the owner's pick, 2026-12-04)", async () => {
    const store = sampleLoanStore({ keepFlagged: ["txn-n2"] });
    const asked = vi.spyOn(store, "reviewClearable");
    renderLoan(store, "loan-note");
    const card = screen.getByRole("region", { name: "ממתין לבדיקה" });
    await waitFor(() => { expect(asked).toHaveBeenCalledWith("loan-note"); });
    await waitFor(() => { expect(within(card).getByRole("link", { name: "עריכה" })).toBeInTheDocument(); });
    expect(within(card).queryByRole("button")).toBeNull();
  });

  it("names only the payments it will clear, and says the others stay for עריכה", async () => {
    const store = twoFlaggedNoteStore();
    renderLoan(store, "loan-note");
    fireEvent.click(await screen.findByRole("button", { name: "הפרטים נכונים" }));
    const sheet = screen.getByRole("dialog", { name: "הפרטים נכונים?" });
    expect(within(sheet).getByText(
      "התשלום ייכנס לדוחות כפי שמולא. תשלום אחד אחר לא תואם לשורה מהבנק ונשאר לעריכה. אפשר לשנות כל תשלום גם אחר כך, מהתנועה שלו.",
    )).toBeInTheDocument();
    fireEvent.click(within(sheet).getByRole("button", { name: "אישור התשלומים" }));
    // The one the sheet named as staying is no surprise: the toast says the confirm, and the card stays for it.
    await waitFor(() => { expect(toast("התשלום אושר")).toBeDefined(); });
    expect(screen.getByRole("region", { name: "ממתין לבדיקה" })).toBeInTheDocument();
    await waitFor(() => { expect(screen.queryByRole("button", { name: "הפרטים נכונים" })).toBeNull(); });
    expect(store.rows()[0]?.flaggedParts).toBe(4);
  });

  it("keeps the card and says to edit a payment the server refused after all (the safety net)", async () => {
    const store = sampleLoanStore({ keepFlagged: ["txn-n2"] });
    // The dry run said it could clear it; by the confirm a re-sync changed the line.
    vi.spyOn(store, "reviewClearable").mockResolvedValue({ clearable: 1 });
    renderLoan(store, "loan-note");
    fireEvent.click(await screen.findByRole("button", { name: "הפרטים נכונים" }));
    fireEvent.click(within(screen.getByRole("dialog", { name: "הפרטים נכונים?" })).getByRole("button", { name: "אישור התשלומים" }));
    await waitFor(() => { expect(toast("תשלום אחד לא תואם לשורה מהבנק. פתחו אותו בעריכה.")).toBeDefined(); });
    expect(screen.getByRole("region", { name: "ממתין לבדיקה" })).toBeInTheDocument();
  });

  it("names the closed books when the server refuses the confirm, and the card stays", async () => {
    const store = sampleLoanStore();
    vi.spyOn(store, "confirmReview").mockRejectedValueOnce(new Error("the books are closed through 2026-09-30"));
    renderLoan(store, "loan-note");
    fireEvent.click(await screen.findByRole("button", { name: "הפרטים נכונים" }));
    fireEvent.click(within(screen.getByRole("dialog", { name: "הפרטים נכונים?" })).getByRole("button", { name: "אישור התשלומים" }));
    await waitFor(() => { expect(toast(/^הספרים סגורים עד 30\/09\/2026\./)).toBeDefined(); });
    expect(screen.getByRole("region", { name: "ממתין לבדיקה" })).toBeInTheDocument();
  });

  it("shows a viewer the check card with no actions and who checks it, and does not ask the server (FLOW-1431)", () => {
    const store = sampleLoanStore();
    const asked = vi.spyOn(store, "reviewClearable");
    renderLoan(store, "loan-note", (ui) => <ViewerPreview>{ui}</ViewerPreview>);
    expect(asked).not.toHaveBeenCalled();
    const card = screen.getByRole("region", { name: "ממתין לבדיקה" });
    expect(within(card).getByText(
      "הסכום, הריבית והפרויקט מולאו לפי התשלומים מהבנק. בעל העסק או עורך יבדקו אותם לפני שהם נכנסים לדוחות.",
    )).toBeInTheDocument();
    expect(within(card).queryByRole("link")).toBeNull();
    expect(within(card).queryByRole("button")).toBeNull();
  });

  it("keeps the owner's check text and עריכה for an editor (FLOW-1431)", async () => {
    renderLoan(sampleLoanStore(), "loan-note", (ui) => <RolePreview role="editor">{ui}</RolePreview>);
    const card = screen.getByRole("region", { name: "ממתין לבדיקה" });
    expect(within(card).getByText("הסכום, הריבית והפרויקט מולאו לפי התשלומים מהבנק. בדקו אותם לפני שהם נכנסים לדוחות.")).toBeInTheDocument();
    expect(within(card).getByRole("link", { name: "עריכה" })).toBeInTheDocument();
    expect(await within(card).findByRole("button", { name: "הפרטים נכונים" })).toBeInTheDocument();
  });

  it("lists the payments left on the schedule under הבאים, in years", () => {
    renderLoan(sampleLoanStore(), "loan-mortgage", undefined, "payments");
    fireEvent.click(screen.getAllByRole("radio", { name: /^הבאים · / })[0] as HTMLElement);
    const years = screen.getAllByRole("heading", { level: 2 }).map((node) => node.textContent);
    expect(years[0]).toBe("2026");
    expect(screen.getAllByText(/^קרן /).length).toBeGreaterThan(0);
  });
});
