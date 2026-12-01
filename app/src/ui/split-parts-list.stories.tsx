import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, within } from "storybook/test";
import type { ServerPart } from "../line-split";
import { SplitPartsList } from "./split-parts-list";

/**
 * FLOW-1374: a split line's parts on the line's screen. Two parts on one category and project tell
 * themselves apart by their memo, shown as a muted second line; a part with no memo is one line.
 * Invented data.
 */
const meta = {
  title: "Components/SplitPartsList",
  parameters: { flowRouter: false },
} satisfies Meta;

export default meta;
type Story = StoryObj<typeof meta>;

const parts: ServerPart[] = [
  { category_id: "c", category_name: "חשמל", project_id: null, project_name: "פרויקט הרצליה", percent: null, rest: false, amount_minor: 120_000n, memo: "חשבון אוקטובר" },
  { category_id: "c", category_name: "חשמל", project_id: null, project_name: "פרויקט הרצליה", percent: null, rest: false, amount_minor: 30_000n, memo: "קנס איחור על התשלום של החודש שעבר, כולל ריבית והצמדה" },
  { category_id: "c", category_name: "ביטוח", project_id: null, project_name: "פרויקט רעננה", percent: null, rest: false, amount_minor: 330_000n, memo: null },
];

export const SamePairWithMemos: Story = {
  name: "Same category and project, with memos",
  render: () => (
    <div className="ui-txn-body">
      <SplitPartsList read={{ currency: "ILS", lineMinor: 480_000n, partsMatch: true, parts }} />
    </div>
  ),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByText("חשבון אוקטובר")).toBeInTheDocument();
    await expect(canvas.getAllByRole("listitem")).toHaveLength(3);
    await expect(canvasElement.querySelectorAll(".ui-split-list-memo")).toHaveLength(2);
    await expect(canvasElement.scrollWidth).toBeLessThanOrEqual(canvasElement.clientWidth);
  },
};
