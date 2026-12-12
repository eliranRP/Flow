import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, userEvent, within } from "storybook/test";
import { SAMPLE_AMOUNT_CHANGES } from "../amount-changes-sample";
import { StoryRoute } from "../ui/story-route";
import { longHebrew } from "../ui/story-support";
import { AmountChangesScreen } from "./amount-changes-screen";

/** FLOW-1437: a mortgage whose escrow went up, and a water bill 6% up, each with its usual amount and three answers. */
const meta = {
  title: "Screens/Amount changes",
  parameters: { flowRouter: false },
  render: () => (
    <StoryRoute entry="/recurring/amounts">
      <AmountChangesScreen sample={SAMPLE_AMOUNT_CHANGES} />
    </StoryRoute>
  ),
} satisfies Meta;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {};

/** While the read is on its way: the title and Back over skeleton rows. */
export const Loading: Story = {
  render: () => (
    <StoryRoute entry="/recurring/amounts?preview=loading">
      <AmountChangesScreen />
    </StoryRoute>
  ),
};

/** Every change answered: nothing left to show. */
export const Empty: Story = {
  render: () => (
    <StoryRoute entry="/recurring/amounts">
      <AmountChangesScreen sample={[]} />
    </StoryRoute>
  ),
};

/** Long names, and more changes than fit (V3-States). */
export const LongContent: Story = {
  render: () => (
    <StoryRoute entry="/recurring/amounts">
      <AmountChangesScreen sample={[...SAMPLE_AMOUNT_CHANGES, ...SAMPLE_AMOUNT_CHANGES].map((row, index) => ({ ...row, transaction_id: `${row.transaction_id}-${String(index)}`, party_name: index % 2 === 0 ? `${row.party_name} ${longHebrew}` : row.party_name }))} />
    </StoryRoute>
  ),
};

/** חד-פעמי sets the alert aside: the row leaves, and the toast offers ביטול. */
export const AnsweredOnce: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const [first] = canvas.getAllByRole("button", { name: "חד-פעמי" });
    await userEvent.click(first as HTMLElement);
    await expect(await within(canvasElement.ownerDocument.body).findByRole("button", { name: "ביטול" })).toBeInTheDocument();
  },
};

/** The read failed: the title stays, with what happened and נסו שוב (V3-States). */
export const Failed: Story = {
  render: () => (
    <StoryRoute entry="/recurring/amounts?preview=error">
      <AmountChangesScreen />
    </StoryRoute>
  ),
};
