import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, within } from "storybook/test";
import { AttentionCards } from "./attention-cards";
import type { BannerRow } from "./banner";
import { AlertIcon, InvoiceIcon, RepeatIcon, TrendUpIcon } from "./icons";
import { longHebrew, oneLineAttention, padded } from "./story-support";

/** FLOW-1043: the "דורש טיפול" row-cards. Invented rows. FLOW-1419: no ✕; a card leaves when its issue is handled. */
const ROWS: BannerRow[] = [
  { id: "changes", to: "/recurring/changes", title: "4 חיובים קבועים השתנו", short: "חיובים קבועים השתנו", tag: "4", icon: <TrendUpIcon size={20} /> },
  // No short title: under 360px the title is cut at its end.
  { id: "gym", to: "/recurring", title: "חדר כושר לא חויב החודש", icon: <RepeatIcon size={20} /> },
  { id: "unpaid", to: "/unpaid", title: "3 חשבוניות פתוחות · $21,300", short: "לגבייה", tag: "$21,300", icon: <InvoiceIcon size={20} /> },
];

/** FLOW-1097: the owner's choice B, one card of each kind the pages build. */
const ONE_LINE: BannerRow[] = [
  { id: "check-2", to: "/loans/1", title: "משכנתא אלון · 2 תשלומים לבדיקה", short: "לבדיקה", tag: "2 תשלומים", icon: <AlertIcon size={20} /> },
  { id: "check-1", to: "/loans/2", title: "הלוואת ציוד · תשלום אחד לבדיקה", short: "לבדיקה", tag: "תשלום אחד", icon: <AlertIcon size={20} /> },
  { id: "late", to: "/loans/2", title: "הלוואת ציוד · תשלום באיחור", short: "הלוואת ציוד", tag: "באיחור", icon: <AlertIcon size={20} /> },
  ...ROWS.filter((row) => row.short != null),
];

const REVIEW: BannerRow = { id: "review", to: "/review", title: "3 תנועות לסקירה", button: { label: "לסקירה", hint: "3 תנועות" } };

const meta = {
  title: "Components/AttentionCards",
  component: AttentionCards,
  tags: ["autodocs"],
  decorators: [padded],
  args: { rows: ROWS },
} satisfies Meta<typeof AttentionCards>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {};

/** The review row comes first. FLOW-1419: no card has a ✕, and there is no hidden-count line. */
export const WithReview: Story = {
  args: { rows: [...ROWS, REVIEW] },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getAllByRole("link")).toHaveLength(4);
    await expect(canvas.queryByRole("button")).toBeNull();
    await expect(canvas.queryByText(/הוסתרו|הצגת הכול/)).toBeNull();
  },
};

/** A long title is cut at its end at 393; under 360px its short title and tag take its place on one line. */
export const LongTitle: Story = {
  args: { rows: [{ id: "long", to: "/recurring", title: longHebrew, short: "שיפוץ הגג", tag: "$21,300", icon: <RepeatIcon size={20} /> }, ...ROWS.slice(1)] },
};

/** FLOW-1097: at 320 the long title's card is "שיפוץ הגג" and its tag, one line; the chevron stays. */
export const LongTitle320: Story = {
  ...LongTitle,
  globals: { viewport: { value: "flow320", isRotated: false } },
  play: async ({ canvasElement }) => {
    await expect(canvasElement.ownerDocument.documentElement.clientWidth).toBeLessThanOrEqual(320);
    await expect(oneLineAttention(canvasElement)).toEqual(["שיפוץ הגג · $21,300", "לגבייה · $21,300"]);
    await expect(within(canvasElement).getByRole("link", { name: longHebrew })).toBeInTheDocument();
  },
};

/** FLOW-1097 (the owner's choice B): at 320 each card is a short title and a tag, on one line, nothing cut. */
export const OneLine320: Story = {
  args: { rows: ONE_LINE },
  globals: { viewport: { value: "flow320", isRotated: false } },
  play: async ({ canvasElement }) => {
    await expect(canvasElement.ownerDocument.documentElement.clientWidth).toBeLessThanOrEqual(320);
    await expect(oneLineAttention(canvasElement)).toEqual([
      "לבדיקה · 2 תשלומים",
      "לבדיקה · תשלום אחד",
      "הלוואת ציוד · באיחור",
      "חיובים קבועים השתנו · 4",
      "לגבייה · $21,300",
    ]);
    await expect(within(canvasElement).getByRole("link", { name: "3 חשבוניות פתוחות · $21,300" })).toBeInTheDocument();
  },
};

/** At 393 the same cards keep their full one-line titles. */
export const OneLine393: Story = {
  args: { rows: ONE_LINE },
  globals: { viewport: { value: "flow393", isRotated: false } },
  play: async ({ canvasElement }) => {
    for (const short of canvasElement.querySelectorAll(".ui-attn-short")) await expect(getComputedStyle(short).display).toBe("none");
    await expect(within(canvasElement).getByText("משכנתא אלון · 2 תשלומים לבדיקה")).toBeVisible();
  },
};
