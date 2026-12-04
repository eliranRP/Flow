import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { describe, expect, it } from "vitest";
import { AttentionCards } from "./attention-cards";
import type { BannerRow } from "./banner";
import { expectRtl } from "./test-support";

const ROWS: BannerRow[] = [
  { id: "changes", to: "/recurring/changes", title: "4 חיובים קבועים השתנו" },
  { id: "review", to: "/review", title: "3 תנועות לסקירה", button: { label: "לסקירה", hint: "3 תנועות" } },
  { id: "unpaid", to: "/unpaid", title: "3 חשבוניות פתוחות" },
];

function cards(rows: readonly BannerRow[] = ROWS) {
  return (
    <MemoryRouter>
      <AttentionCards rows={rows} />
    </MemoryRouter>
  );
}

describe("AttentionCards (FLOW-1043, FLOW-1419)", () => {
  it("puts the review row first, each card one link with no ✕", () => {
    expectRtl();
    const { container } = render(cards());
    expect(screen.getByRole("heading", { level: 2, name: "דורש טיפול" })).toBeInTheDocument();
    const links = screen.getAllByRole("link");
    expect(links.map((link) => link.textContent)).toEqual(["3 תנועות לסקירה", "4 חיובים קבועים השתנו", "3 חשבוניות פתוחות"]);
    expect(links[0]).toHaveAttribute("href", "/review");
    // FLOW-1419 (decision 0279): no card can be hidden, so there is no button at all and no hidden-count line.
    expect(screen.queryByRole("button")).toBeNull();
    expect(screen.queryByText(/הוסתרו|הצגת הכול/)).toBeNull();
    expect(container.querySelector("section")).toHaveAttribute("aria-live", "polite");
  });

  it("drops a card once what it counts is handled, and the section with the last one", () => {
    const { rerender, container } = render(cards());
    // The invoices were collected: their row leaves the rows the screen passes, so the card goes.
    rerender(cards(ROWS.filter((row) => row.id !== "unpaid")));
    expect(screen.queryByText("3 חשבוניות פתוחות")).toBeNull();
    expect(screen.getAllByRole("link")).toHaveLength(2);
    rerender(cards([]));
    expect(container.querySelector("section, ul, a")).toBeNull();
    // Nothing remembers a card: the same row coming back draws again.
    rerender(cards());
    expect(screen.getByText("3 חשבוניות פתוחות")).toBeInTheDocument();
  });

  it("names its section by its title", () => {
    render(<MemoryRouter><AttentionCards rows={[{ id: "late:gym", to: "/recurring/expense/gym", title: "חדר כושר לא חויב" }]} title="לא הגיעו" /></MemoryRouter>);
    expect(screen.getByRole("region", { name: "לא הגיעו" })).toBeInTheDocument();
  });

  it("FLOW-1097: draws a short title and tag beside the title, keeping the full title as the link's name", () => {
    const { container } = render(cards([
      { id: "unpaid", to: "/unpaid", title: "3 חשבוניות פתוחות · $21,300", short: "לגבייה", tag: "$21,300" },
      { id: "gym", to: "/recurring", title: "חדר כושר לא חויב" },
    ]));
    const [unpaid, gym] = screen.getAllByRole("link");
    expect(unpaid).toHaveAccessibleName("3 חשבוניות פתוחות · $21,300");
    expect(unpaid).toHaveClass("ui-attn-link-short");
    const shortSet = container.querySelector(".ui-attn-short");
    expect(shortSet).toHaveAttribute("aria-hidden", "true");
    expect([...(shortSet?.children ?? [])].map((part) => part.getAttribute("data-text"))).toEqual(["לגבייה", "$21,300"]);
    // The words are in the page once: the title.
    expect(screen.getAllByText(/חשבוניות פתוחות/)).toHaveLength(1);
    // A row without both keeps only its title, cut at its end under 360px.
    expect(gym).not.toHaveClass("ui-attn-link-short");
    expect(gym).not.toHaveAttribute("aria-label");
  });
});
