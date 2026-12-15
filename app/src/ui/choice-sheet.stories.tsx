import type { Meta, StoryObj } from "@storybook/react-vite";
import { paceSheetCopy } from "./pace";
import { ChoiceSheet } from "./choice-sheet";
import { BASIS_COPY, CURRENCY_COPY } from "./company-choices";
import { THEME_COPY } from "./theme-choices";
import { padded } from "./story-support";

/** One sheet of radio rows that apply on tap: currency, basis and pace (FLOW-103, FLOW-504, FLOW-415). */
const meta = {
  title: "Components/ChoiceSheet",
  component: ChoiceSheet,
  decorators: [padded],
  globals: { viewport: { value: "flow390-short", isRotated: false } },
} satisfies Meta<typeof ChoiceSheet>;

export default meta;
type Story = StoryObj<typeof meta>;

const noop = () => undefined;

export const Default: Story = {
  args: { copy: CURRENCY_COPY, open: true, onOpenChange: noop, value: "ILS", saving: null, onPick: noop },
};
export const WithDescriptions: Story = {
  args: { copy: BASIS_COPY, open: true, onOpenChange: noop, value: "cash", saving: null, onPick: noop },
};
/** The tapped row spins; the other rows wait until the save settles. */
export const Saving: Story = {
  args: { copy: paceSheetCopy(null), open: true, onOpenChange: noop, value: "month", saving: "2months", onPick: noop },
};
/** Settings › מראה (FLOW-372): the default, which follows the phone, with its subtitle. */
export const ThemeFollowsDevice: Story = {
  args: { copy: THEME_COPY, open: true, onOpenChange: noop, value: "system", saving: null, onPick: noop },
};
/** FLOW-1137: the choices are still loading (the recurring charge's project picker): skeleton radio rows, not an empty sheet. */
export const Loading: Story = {
  args: {
    copy: { historyKey: "charge-project", title: "פרויקט", subtitle: "חל על כל התשלומים של ספק לדוגמה, גם הקודמים", choices: [] },
    open: true,
    onOpenChange: noop,
    value: "",
    saving: null,
    onPick: noop,
    loading: true,
  },
};
