import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, userEvent, waitFor, within } from "storybook/test";
import { LOAN_SUMMARY_SAMPLE } from "../dev/loan-summary-sample";
import { sampleLoanStore } from "../dev/loan-detail-sample";
import { StoryRoute } from "../ui/story-route";
import { longHebrew, oneLineAttention } from "../ui/story-support";
import { ViewerPreview } from "../use-is-viewer";
import { ExampleBar, pagesBusiness, storyBody } from "../ui/screen-stories-support";
import type { LoanListRow } from "./loan-list";
import { LoansScreen, type LoansSample } from "./loans-screen";

/**
 * The הלוואות tab (FLOW-139b, FLOW-1046 V3-Loans): the band with what is left to pay, דורש טיפול, the פעילות /
 * נסגרו segment and the rows, in groups by kind where a kind has two or more loans (FLOW-1410). Invented loans.
 */
const ROWS = sampleLoanStore().rows();

const pagesLoans: LoanListRow[] = [
  { id: "l1", name: "משכנתא אלון", currency: "USD", balanceMinor: 20_000_000n, flaggedParts: 2, projectId: "p1", projectName: "וילה אלון", next: { dueDate: "2026-11-20", amountMinor: 524_000n } },
  { id: "l2", name: "הלוואת ציוד", currency: "USD", balanceMinor: 5_000_000n, flaggedParts: 1, projectId: "p2", projectName: "פרויקט גפן", kind: "interest_only", next: { dueDate: "2026-11-15", amountMinor: 131_200n } },
  // FLOW-1258: a scheduled payment with nothing recorded for it.
  { id: "l3", name: "גישור הגפן", currency: "USD", balanceMinor: 8_000_000n, flaggedParts: 0, projectId: "p2", projectName: "פרויקט גפן", next: { dueDate: "2026-12-01", amountMinor: 210_000n }, lateOn: "2026-11-01" },
];

/** FLOW-1410: one loan of each kind, so no kind has two and the list is flat, each row saying its kind. */
const FLAT_ROWS: LoanListRow[] = pagesLoans.slice(0, 2);

/** FLOW-1337: the kept list on a new day, offline: no outlooks for today, so no next payment and no late mark, and the rows do not say בלי תשלום קבוע (FLOW-1339). */
const KEPT_ROWS: LoanListRow[] = pagesLoans.map(({ next: _next, lateOn: _lateOn, ...row }) => ({ ...row, outlooksUnknown: true as const }));

/** Long names and many rows, for the long-content state (V3-States). */
const LONG_ROWS: LoanListRow[] = Array.from({ length: 14 }, (_, index) => ({
  id: `long-${String(index)}`,
  name: index === 0 ? longHebrew : `הלוואה ${String(index + 1)}`,
  currency: "USD",
  balanceMinor: BigInt(10_000_000 + index * 1_234_500),
  flaggedParts: 0,
  projectId: null,
  projectName: index === 0 ? longHebrew : `פרויקט ${String(index + 1)}`,
  kind: index % 3 === 0 ? "interest_only" : index % 3 === 1 ? "amortizing" : "demand",
  ...(index % 3 === 2 ? {} : { next: { dueDate: "2026-12-01", amountMinor: 250_000n } }),
}));

/**
 * Stories pick the loans by name, never as args: the loans carry bigint amounts, and Storybook sends
 * args across the manager channel with JSON.stringify (story-args.test.ts).
 */
type LoansData = "pages" | "flat" | "kept" | "rows" | "long" | "empty" | "loading" | "error";

/** FLOW-962: the offline stories' read, 09:41 Israel time. */
const OFFLINE_SINCE = Date.UTC(2026, 9, 9, 6, 41);

function Tab({ data, closedOpen = false, viewer = false, offline = false }: { data: LoansData; closedOpen?: boolean; viewer?: boolean; offline?: boolean }) {
  const loans: LoansSample["loans"] = data === "pages" ? pagesLoans : data === "flat" ? FLAT_ROWS : data === "kept" ? KEPT_ROWS : data === "rows" ? ROWS : data === "long" ? LONG_ROWS : data === "empty" ? [] : data;
  const screen = (
    <LoansScreen
      sample={{ ...pagesBusiness, loans, loanCurrency: "USD", ...(data === "rows" || data === "pages" ? { summary: LOAN_SUMMARY_SAMPLE } : {}), ...(offline ? { offlineSince: OFFLINE_SINCE } : {}) }}
      closedOpen={closedOpen}
    />
  );
  return (
    <StoryRoute entry="/loans" tabs>
      <ExampleBar />
      {viewer ? <ViewerPreview>{screen}</ViewerPreview> : screen}
    </StoryRoute>
  );
}

function clearHidden() {
  try {
    window.localStorage.removeItem("flow.attention.loans");
  } catch {
    // No storage: nothing to clear.
  }
}

const meta = {
  title: "Screens/Loans",
  parameters: { flowRouter: false },
  component: Tab,
  args: { data: "pages" },
  beforeEach: clearHidden,
} satisfies Meta<typeof Tab>;

export default meta;
type Story = StoryObj<typeof meta>;

/** פעילות: a kind with two or more loans under a one-line head, the other loans after it with their kind in the hint (FLOW-1410). */
export const List: Story = {
  name: "Loans",
  args: { data: "rows" },
};

/** FLOW-1410: no kind has two loans, so the list is flat and each row's hint starts with its kind. */
export const Flat: Story = {
  name: "Loans, flat",
  args: { data: "flat" },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await canvas.findByRole("button", { name: /^משכנתא אלון, / });
    await expect(canvas.queryByRole("heading", { name: "פריסה רגילה" })).toBeNull();
    await expect(canvas.getByRole("button", { name: /^הלוואת ציוד, .*ריבית בלבד/ })).toBeVisible();
  },
};

/** נסגרו: how and when each loan ended. */
export const Closed: Story = {
  name: "Loans, closed",
  args: { data: "rows", closedOpen: true },
  play: async ({ canvasElement }) => {
    const body = storyBody(canvasElement);
    await expect(await body.findByRole("button", { name: /נפרעה/ })).toBeVisible();
  },
};

/** The segment switches between פעילות and נסגרו. */
export const FilterSwitch: Story = {
  name: "Loans, filter",
  args: { data: "rows" },
  play: async ({ canvasElement }) => {
    const radios = within(canvasElement).getAllByRole("radio", { name: /^נסגרו · / });
    await userEvent.click(radios[0] as HTMLElement);
    await expect(radios[0]).toHaveAttribute("aria-checked", "true");
  },
};

/** Scrolled: the band bar slides in and the segment docks into it. */
export const Docked: Story = {
  name: "Loans, docked",
  args: { data: "long" },
  play: async ({ canvasElement }) => {
    // Scroll to the end, not a fixed offset.
    window.scrollTo({ top: document.documentElement.scrollHeight, behavior: "instant" });
    await waitFor(() => expect(canvasElement.querySelector(".ui-compact-dock")).toHaveAttribute("data-open"));
  },
};

/** דורש טיפול: the loans waiting for a check and the late payment (FLOW-1258). */
export const Attention: Story = {
  name: "Loans, attention",
  args: { data: "pages" },
};

/** FLOW-1097 (the owner's choice B): at 320 "לבדיקה" with the count, and the loan with when; one line each. */
export const Attention320: Story = {
  name: "Loans, attention, one line at 320",
  args: { data: "pages" },
  globals: { viewport: { value: "flow320", isRotated: false } },
  play: async ({ canvasElement }) => {
    await expect(canvasElement.ownerDocument.documentElement.clientWidth).toBeLessThanOrEqual(320);
    await within(canvasElement).findByRole("link", { name: "משכנתא אלון · 2 תשלומים לבדיקה" });
    await expect(oneLineAttention(canvasElement)).toEqual(["גישור הגפן · באיחור", "לבדיקה · תשלום אחד", "לבדיקה · 2 תשלומים"]);
    // FLOW-1265: a row's hint part that wraps is wholly below its box, never a sliver under the first line.
    const parts = [...canvasElement.querySelectorAll<HTMLElement>(".ui-row-hint-line .ui-hint-part")];
    await expect(parts.length).toBeGreaterThan(0);
    for (const part of parts) {
      const box = (part.parentElement as HTMLElement).getBoundingClientRect();
      const rect = part.getBoundingClientRect();
      await expect(rect.bottom <= box.bottom + 0.5 || rect.top >= box.bottom - 0.5).toBe(true);
    }
  },
};

/** FLOW-1338, FLOW-1351: at 393 the cards' titles start with the loan's name; a row's "הבא dd/mm · $amount" shows whole or drops with what follows; never "הבא…". */
export const Attention393: Story = {
  name: "Loans, attention, hint at 393",
  args: { data: "pages" },
  globals: { viewport: { value: "flow393", isRotated: false } },
  play: async ({ canvasElement }) => {
    await expect(canvasElement.ownerDocument.documentElement.clientWidth).toBeLessThanOrEqual(393);
    await within(canvasElement).findByRole("link", { name: "משכנתא אלון · 2 תשלומים לבדיקה" });
    // FLOW-1351: two check cards for two loans are told apart: each visible title starts with its loan's name.
    const titles = [...canvasElement.querySelectorAll<HTMLElement>(".ui-attn-text")].filter((node) => getComputedStyle(node).display !== "none").map((node) => node.textContent);
    for (const name of ["משכנתא אלון", "הלוואת ציוד", "גישור הגפן"]) await expect(titles.filter((title) => title.startsWith(`${name} · `))).toHaveLength(1);
    await expect(titles).toHaveLength(3);
    for (const line of canvasElement.querySelectorAll<HTMLElement>(".ui-row-hint-line")) {
      const box = line.getBoundingClientRect();
      for (const part of line.querySelectorAll<HTMLElement>(".ui-hint-part")) {
        const rect = part.getBoundingClientRect();
        const shown = rect.bottom <= box.bottom + 0.5 && rect.top >= box.top - 0.5;
        const text = part.textContent;
        // A shown payment part is whole (its scroll width fits); a part that is not shown is below the line.
        if (shown && text.includes("הבא")) {
          const inner = part.querySelector<HTMLElement>(".ui-hint-text");
          await expect(inner == null || inner.scrollWidth <= inner.clientWidth + 1).toBe(true);
          await expect(text).toMatch(/הבא \d\d\/\d\d · /);
        }
      }
    }
  },
};

/** One card hidden: the head offers "1 הוסתרו · הצגה". */
export const AttentionSomeHidden: Story = {
  name: "Loans, attention, one hidden",
  args: { data: "pages" },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const [first] = canvas.getAllByRole("button", { name: /^הסתרה: / });
    await userEvent.click(first as HTMLElement);
    await expect(await canvas.findByRole("button", { name: "1 הוסתרו · הצגה" })).toBeVisible();
  },
};

/** Every card hidden: one line, "אין מה לטפל · הכול נסקר". */
export const AttentionAllHidden: Story = {
  name: "Loans, attention, all hidden",
  args: { data: "pages" },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    for (const button of canvas.getAllByRole("button", { name: /^הסתרה: / })) await userEvent.click(button);
    await waitFor(() => expect(canvas.getByText(/אין מה לטפל/)).toBeVisible(), { timeout: 3000 });
  },
};

/** Long names and many rows (V3-States). */
export const LongContent: Story = {
  name: "Loans, long content",
  args: { data: "long" },
};

/** FLOW-962: offline, the list keeps its figures and says which moment they are from. */
export const ListOffline: Story = {
  name: "Offline",
  args: { data: "rows", offline: true },
};

/** FLOW-1337: a new day offline: the list is kept, today's outlooks are not. The loans show, never "אין הלוואות". */
export const ListOfflineNewDay: Story = {
  name: "Offline, new day",
  args: { data: "kept", offline: true },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await canvas.findByRole("button", { name: /^משכנתא אלון, / });
    await expect(canvas.queryByText(/אין הלוואות/)).toBeNull();
    await expect(canvas.getByText(/אין חיבור/)).toBeVisible();
    await expect(canvas.queryByText(/בלי תשלום קבוע/)).toBeNull();
  },
};

export const Empty: Story = {
  name: "Loans, empty",
  args: { data: "empty" },
};

export const Loading: Story = {
  name: "Loans, loading",
  args: { data: "loading" },
};

export const LoadError: Story = {
  name: "Loans, error",
  args: { data: "error" },
};

export const Viewer: Story = {
  name: "Loans, viewer",
  args: { data: "pages", viewer: true },
};
