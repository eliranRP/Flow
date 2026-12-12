import type { RecurringAmountChange } from "@flow/shared";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen } from "@testing-library/react";
import type { ReactNode } from "react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";
import { SAMPLE_AMOUNT_CHANGES } from "../amount-changes-sample";
import { ToastProvider } from "../ui/toast";
import { AmountChangesScreen } from "./amount-changes-screen";

const db = vi.hoisted(() => ({ hold: false }));

vi.mock("../use-is-viewer", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../use-is-viewer")>()),
  useHoldWrites: () => db.hold,
}));

function withQuery(node: ReactNode) {
  return <QueryClientProvider client={new QueryClient()}><ToastProvider>{node}</ToastProvider></QueryClientProvider>;
}

function renderWith(sample: readonly RecurringAmountChange[]) {
  return render(withQuery(
    <MemoryRouter initialEntries={["/recurring/amounts"]}>
      <AmountChangesScreen sample={sample} />
    </MemoryRouter>,
  ));
}

describe("סכומים שהשתנו (FLOW-1437)", () => {
  afterEach(() => {
    db.hold = false;
  });
  it("lists each changed payment with its usual amount, the difference and the part that explains it", () => {
    renderWith(SAMPLE_AMOUNT_CHANGES);
    expect(screen.getByRole("heading", { name: "סכומים שהשתנו" })).toBeTruthy();
    expect(screen.getByRole("heading", { name: "2 סכומים לבדיקה" })).toBeTruthy();
    const links = screen.getAllByRole("link").filter((link) => link.getAttribute("href")?.startsWith("/recurring/expense/"));
    expect(links.map((link) => link.getAttribute("href"))).toEqual(["/recurring/expense/s-harbor?project=p-elm", "/recurring/expense/s-bayside"]);
    expect(links[0]?.textContent).toContain("Harbor Servicing · Elm House");
    expect(links[0]?.textContent).toContain("צפוי ₪1,988");
    expect(links[0]?.textContent).toContain("ההפרש נראה כמו מסים וביטוח");
    expect(links[1]?.textContent).not.toContain("ההפרש נראה כמו");
  });

  it("offers three answers on each payment; one leaves the list with ביטול in its toast", async () => {
    renderWith(SAMPLE_AMOUNT_CHANGES);
    const group = screen.getByRole("group", { name: "תשובה: Bayside Water" });
    expect([...group.querySelectorAll("button")].map((button) => button.textContent)).toEqual(["עדכון מהחודש", "חד-פעמי", "התעלמות"]);
    fireEvent.click(screen.getAllByRole("button", { name: "חד-פעמי" })[1] as HTMLElement);
    expect(await screen.findByText("נשאר חד-פעמי: Bayside Water")).toBeTruthy();
    expect(screen.queryByRole("group", { name: "תשובה: Bayside Water" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "ביטול" }));
    expect(await screen.findByRole("group", { name: "תשובה: Bayside Water" })).toBeTruthy();
  });

  it("says so when nothing changed", () => {
    renderWith([]);
    expect(screen.getByText("אין שינויים")).toBeTruthy();
  });

  it("עדכון מהחודש names an escrow change on a loan and the usual amount on any other", async () => {
    renderWith(SAMPLE_AMOUNT_CHANGES);
    fireEvent.click(screen.getAllByRole("button", { name: "עדכון מהחודש" })[0] as HTMLElement);
    expect(await screen.findByText("מסים וביטוח עודכנו מהחודש: Harbor Servicing")).toBeTruthy();
    expect(screen.queryByRole("group", { name: "תשובה: Harbor Servicing · Elm House" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "עדכון מהחודש" }));
    expect(await screen.findByText("הסכום הרגיל עודכן: Bayside Water")).toBeTruthy();
  });

  it("hides the three answers while writes are held", () => {
    db.hold = true;
    renderWith(SAMPLE_AMOUNT_CHANGES);
    expect(screen.queryByRole("button", { name: "עדכון מהחודש" })).toBeNull();
    expect(screen.queryByRole("button", { name: "חד-פעמי" })).toBeNull();
    expect(screen.queryByRole("button", { name: "התעלמות" })).toBeNull();
    expect(screen.getByRole("heading", { name: "2 סכומים לבדיקה" })).toBeTruthy();
  });
});
