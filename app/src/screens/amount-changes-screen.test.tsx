import type { RecurringAmountChange } from "@flow/shared";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen } from "@testing-library/react";
import type { ReactNode } from "react";
import { MemoryRouter } from "react-router-dom";
import { describe, expect, it } from "vitest";
import { SAMPLE_AMOUNT_CHANGES } from "../amount-changes-sample";
import { ToastProvider } from "../ui/toast";
import { RolePreview, ViewerPreview } from "../use-is-viewer";
import { AmountChangesScreen } from "./amount-changes-screen";

function withQuery(node: ReactNode) {
  return <QueryClientProvider client={new QueryClient()}><ToastProvider>{node}</ToastProvider></QueryClientProvider>;
}

function renderWith(sample: readonly RecurringAmountChange[], wrap?: (node: ReactNode) => ReactNode) {
  const screenNode = (
    <MemoryRouter initialEntries={["/recurring/amounts"]}>
      <AmountChangesScreen sample={sample} />
    </MemoryRouter>
  );
  return render(withQuery(wrap == null ? screenNode : wrap(screenNode)));
}

describe("סכומים שהשתנו (FLOW-1437)", () => {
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

  it("lets a viewer read each changed payment and hides every answer", () => {
    renderWith(SAMPLE_AMOUNT_CHANGES, (node) => <ViewerPreview>{node}</ViewerPreview>);
    expect(screen.getByText("Harbor Servicing · Elm House")).toBeTruthy();
    expect(screen.getByText("Bayside Water")).toBeTruthy();
    expect(screen.queryByRole("group", { name: /^תשובה:/ })).toBeNull();
    expect(screen.queryByRole("button", { name: "עדכון מהחודש" })).toBeNull();
    expect(screen.queryByRole("button", { name: "חד-פעמי" })).toBeNull();
    expect(screen.queryByRole("button", { name: "התעלמות" })).toBeNull();
  });

  it("still offers the three answers to an editor", () => {
    renderWith(SAMPLE_AMOUNT_CHANGES, (node) => <RolePreview role="editor">{node}</RolePreview>);
    expect(screen.getByRole("group", { name: "תשובה: Bayside Water" })).toBeTruthy();
    expect(screen.getAllByRole("button", { name: "עדכון מהחודש" })).toHaveLength(2);
  });
});
