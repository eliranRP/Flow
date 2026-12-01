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
});
