import { render, screen } from "@testing-library/react";
import type { ServerPart } from "../line-split";
import { describe, expect, it } from "vitest";
import { SplitPartsList } from "./split-parts-list";

const read = (parts: ServerPart[]) => ({ currency: "ILS", lineMinor: 0n, partsMatch: true, parts });

describe("SplitPartsList (FLOW-1374)", () => {
  const parts: ServerPart[] = [
    { category_id: "c", category_name: "חשמל", project_id: null, project_name: "פרויקט הרצליה", percent: null, rest: false, amount_minor: 120_000n, memo: "חשבון אוקטובר" },
    { category_id: "c", category_name: "חשמל", project_id: null, project_name: "פרויקט הרצליה", percent: null, rest: false, amount_minor: 30_000n, memo: "קנס איחור" },
    { category_id: "c", category_name: "ביטוח", project_id: null, project_name: null, percent: null, rest: false, amount_minor: 5_000n, memo: null },
  ];

  it("shows a part's memo under its category and amount, as the person's own text", () => {
    render(<SplitPartsList read={read(parts)} />);
    const items = screen.getAllByRole("listitem");
    expect(items).toHaveLength(3);
    const first = items[0]?.querySelector(".ui-split-list-memo");
    expect(first?.textContent).toBe("חשבון אוקטובר");
    expect(first?.getAttribute("dir")).toBe("auto");
    expect(items[1]?.querySelector(".ui-split-list-memo")?.textContent).toBe("קנס איחור");
    // The memo comes after the category line, not inside it.
    expect(items[0]?.querySelector(".ui-split-list-main")?.textContent).not.toContain("חשבון אוקטובר");
  });

  it("draws no memo line for a part without one, or with only spaces", () => {
    render(<SplitPartsList read={read([...parts.slice(2), { category_id: "c", category_name: "מים", project_id: null, project_name: null, percent: null, rest: false, amount_minor: 100n, memo: "   " }])} />);
    expect(document.querySelectorAll(".ui-split-list-memo")).toHaveLength(0);
    expect(screen.getAllByRole("listitem")).toHaveLength(2);
  });

  const part = (over: Partial<ServerPart>): ServerPart => ({ category_id: "c", category_name: "חשמל", project_id: null, project_name: null, percent: null, rest: false, amount_minor: 10_000n, memo: null, ...over });

  it("draws nothing with no read, or no parts", () => {
    const { container, rerender } = render(<SplitPartsList read={null} />);
    expect(container.firstChild).toBeNull();
    rerender(<SplitPartsList read={read([])} />);
    expect(container.firstChild).toBeNull();
  });

  it("joins category and project, falls back to חלק, and keeps the amount left-to-right", () => {
    render(<SplitPartsList read={read([part({ project_name: "פרויקט הרצליה" }), part({ category_name: null })])} />);
    const items = screen.getAllByRole("listitem");
    expect(items[0]?.querySelector(".ui-split-list-name")?.textContent).toBe("חשמל · פרויקט הרצליה");
    expect(items[1]?.querySelector(".ui-split-list-name")?.textContent).toBe("חלק");
    const amount = items[0]?.querySelector("bdi");
    expect(amount?.getAttribute("dir")).toBe("ltr");
    expect(amount?.textContent).toContain("100");
  });

  it("tags a part on the other kind's category with החזר, as the editor does, but not the line's own", () => {
    const categories = [{ id: "c-exp", name: "חשמל", kind: "expense" }, { id: "c-inc", name: "שכירות", kind: "income" }];
    render(<SplitPartsList read={read([part({ category_id: "c-exp" }), part({ category_id: "c-inc", category_name: "שכירות" })])} categories={categories} direction="expense" lineCategoryId="c-exp" />);
    const items = screen.getAllByRole("listitem");
    expect(items[0]?.textContent).not.toContain("החזר");
    expect(items[1]?.textContent).toContain("החזר");
  });

  it("shows a gross-up part with a minus, since it nets against the line", () => {
    render(<SplitPartsList read={read([part({ amount_minor: 85_000n }), part({ amount_minor: 2_500n, grossUp: true, effect: "contra" })])} />);
    const amounts = screen.getAllByRole("listitem").map((item) => item.querySelector("bdi")?.textContent ?? "");
    expect(amounts[0]?.startsWith("−")).toBe(false);
    expect(amounts[1]?.startsWith("−")).toBe(true);
  });
});
