import { screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { amountChangeView } from "../amount-changes";
import { TrendDownIcon, TrendUpIcon } from "../ui/icons";
import { SAMPLE_AMOUNT_CHANGES } from "../amount-changes-sample";
import { cashMonthKey } from "../cash";
import { sampleCashMonths } from "../dev/cash-sample";
import { renderWithProviders } from "../test-render";
import type { ChargeChangeView } from "../forecast";
import type { HomeActivityData } from "./home-activity";
import { attentionRows, CashHome } from "./HomeScreen";

const ACTIVITY: HomeActivityData = { schedule: [], scheduleFailed: false, lines: [], linesFailed: false, onRetry: () => undefined };

/** The live Home's rows: the unpaid figures count only while unpaid is ready (HomeScreen). */
function renderHome({
  review,
  unpaid,
  gross = 0n,
  phase = "ready",
  search = "",
  syncing = null,
  changes = [],
}: {
  review: number;
  unpaid: number;
  gross?: bigint;
  phase?: "loading" | "error" | "empty" | "ready";
  search?: string;
  syncing?: string | null;
  changes?: ChargeChangeView[];
}) {
  const data = sampleCashMonths();
  const currentKey = cashMonthKey(data.months[0]?.month ?? "");
  const ready = phase === "ready";
  return renderWithProviders(
    <CashHome
      data={data}
      monthKey={currentKey}
      currentKey={currentKey}
      previewing={false}
      search={search}
      attention={attentionRows({
        pending: review,
        unpaidCount: ready ? unpaid : 0,
        unpaidGross: ready ? gross : 0n,
        changes,
        search,
      })}
      activity={ACTIVITY}
      syncing={syncing}
      onStepMonth={() => undefined}
    />,
    { route: `/${search}` },
  );
}

const reviewLink = () => screen.queryByRole("link", { name: /לאישור/ });
const unpaidLink = () => screen.queryByRole("link", { name: /חשבוני(ת|ות) פתוח/ });

describe("Home's attention cards (FLOW-321, FLOW-1036)", () => {
  it("shows no section when nothing waits and nothing is unpaid", () => {
    renderHome({ review: 0, unpaid: 0 });
    expect(reviewLink()).toBeNull();
    expect(unpaidLink()).toBeNull();
    expect(document.querySelector(".ui-attn")).toBeNull();
  });

  it("puts the review card first, then the unpaid card, neither with an X", () => {
    renderHome({ review: 7, unpaid: 3, gross: 2_340_000n });
    const review = screen.getByRole("link", { name: "7 פריטים ממתינים לאישור" });
    const unpaid = screen.getByRole("link", { name: /^3 חשבוניות פתוחות · /u });
    expect(review).toHaveAttribute("href", "/review");
    expect(unpaid).toHaveAttribute("href", "/unpaid");
    expect(review.compareDocumentPosition(unpaid) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(screen.queryByRole("button", { name: /הסתרה/ })).toBeNull();
  });

  it("comes before the month's activity", () => {
    renderHome({ review: 7, unpaid: 3, gross: 2_340_000n });
    const cards = document.querySelector(".ui-attn");
    const activity = screen.getByRole("region", { name: "תנועות החודש" });
    expect((cards as Element).compareDocumentPosition(activity) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it("has no ✕ and no hidden-count line: a card leaves only when what it counts is handled (FLOW-1419)", () => {
    const { unmount } = renderHome({ review: 2, unpaid: 3, gross: 2_340_000n });
    expect(screen.queryByRole("button", { name: /^הסתרה/ })).toBeNull();
    expect(screen.queryByText(/הוסתרו/)).toBeNull();
    unmount();
    // The invoices were collected and the review approved: both cards leave, and so does the section.
    renderHome({ review: 0, unpaid: 0 });
    expect(unpaidLink()).toBeNull();
    expect(reviewLink()).toBeNull();
    expect(document.querySelector(".ui-attn")).toBeNull();
    expect(screen.queryByText("אין מה לטפל · הכול נסקר")).toBeNull();
  });

  it("draws one changed charge as its own card, and two or more as one", () => {
    const change: ChargeChangeView = { id: "t1", title: "חשמל עלה", down: false, now: "$250", usual: "$180", href: "/transactions/t1" };
    const [row] = attentionRows({ pending: 0, unpaidCount: 0, unpaidGross: 0n, changes: [change], search: "" });
    expect([row?.id, row?.to]).toEqual(["change:t1", "/transactions/t1"]);
    const both = attentionRows({ pending: 0, unpaidCount: 0, unpaidGross: 0n, changes: [change, { ...change, id: "t2" }], search: "" });
    expect(both.map((card) => [card.id, card.to])).toEqual([["changes", "/recurring/changes"]]);
    expect(attentionRows({ pending: 0, unpaidCount: 0, unpaidGross: 0n, changes: [], search: "" })).toEqual([]);
  });

  it("draws one amount change as a card naming its payee, and two or more as one count (FLOW-1437)", () => {
    const views = SAMPLE_AMOUNT_CHANGES.map(amountChangeView);
    const [one] = attentionRows({ pending: 0, unpaidCount: 0, unpaidGross: 0n, changes: [], amountChanges: views.slice(0, 1), search: "?preview=1" });
    expect([one?.id, one?.to, one?.tag]).toEqual(["amount-changes", "/recurring/amounts?preview=1", "₪2,236"]);
    const both = attentionRows({ pending: 0, unpaidCount: 0, unpaidGross: 0n, changes: [], amountChanges: views, search: "" });
    expect(both.map((card) => [card.id, card.to, card.tag])).toEqual([["amount-changes", "/recurring/amounts", "2"]]);
    // Any rise draws the up arrow; a card that only fell draws the down one.
    const water = SAMPLE_AMOUNT_CHANGES[1];
    const roseView = views[0];
    if (water == null || roseView == null) throw new Error("sample");
    const down = amountChangeView({ ...water, difference_minor: -900n });
    const [fell] = attentionRows({ pending: 0, unpaidCount: 0, unpaidGross: 0n, changes: [], amountChanges: [down], search: "" });
    expect(fell?.icon).toMatchObject({ type: TrendDownIcon });
    const [rose] = attentionRows({ pending: 0, unpaidCount: 0, unpaidGross: 0n, changes: [], amountChanges: [down, roseView], search: "" });
    expect(rose?.icon).toMatchObject({ type: TrendUpIcon });
    const [onlyDown] = attentionRows({ pending: 0, unpaidCount: 0, unpaidGross: 0n, changes: [], amountChanges: [down, { ...down, id: "t-other" }], search: "" });
    expect(onlyDown?.icon).toMatchObject({ type: TrendDownIcon });
  });

  it("keeps the preview search on both cards", () => {
    renderHome({ review: 2, unpaid: 2, gross: 200_000n, search: "?preview=1" });
    expect(reviewLink()).toHaveAttribute("href", "/review?preview=1");
    expect(unpaidLink()).toHaveAttribute("href", "/unpaid?preview=1");
  });

  it("drops the unpaid card while unpaid is loading or failed", () => {
    for (const phase of ["loading", "error"] as const) {
      const { unmount } = renderHome({ review: 3, unpaid: 2, gross: 200_000n, phase });
      expect(reviewLink()).toBeInTheDocument();
      expect(unpaidLink()).toBeNull();
      unmount();
    }
  });
});

describe("Home's sync strip (board States, syncing)", () => {
  it("says what syncs while a refresh runs", () => {
    renderHome({ review: 0, unpaid: 0, syncing: "מסנכרן עם Mercury…" });
    expect(document.querySelector(".ui-sync")?.textContent).toBe("מסנכרן עם Mercury…");
  });

  it("draws no strip when nothing syncs", () => {
    renderHome({ review: 0, unpaid: 0 });
    expect(document.querySelector(".ui-sync")).toBeNull();
  });
});
