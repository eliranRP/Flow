import { useState } from "react";
import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, within } from "storybook/test";
import { AMOUNT_COMMA_ERROR } from "./amount-input";
import { MoneyField, PercentField } from "./money-field";
import { longHebrew, padded } from "./story-support";

function Demo({ label, value = "", error, disabled, prefix }: { label: string; value?: string; error?: string; disabled?: boolean; prefix?: string }) {
  const [amount, setAmount] = useState(value);
  return <MoneyField label={label} value={amount} onValueChange={setAmount} error={error} disabled={disabled} prefix={prefix} />;
}

function PercentDemo({ label, value = "", error, disabled = false }: { label: string; value?: string; error?: string; disabled?: boolean }) {
  const [share, setShare] = useState(value);
  return <PercentField label={label} value={share} onValueChange={setShare} error={error} disabled={disabled} />;
}

const meta = {
  title: "Components/MoneyField",
  component: MoneyField,
  decorators: [padded],
} satisfies Meta<typeof MoneyField>;

export default meta;
type Story = StoryObj<typeof meta>;

const args = { label: "סכום לפני מע״מ", value: "", onValueChange: () => undefined };

export const Default: Story = { args: { ...args, value: "1500" }, render: () => <Demo label="סכום לפני מע״מ" value="1500" /> };
export const Disabled: Story = { args: { ...args, value: "1500" }, render: () => <Demo label="סכום לפני מע״מ" value="1500" disabled /> };
export const Error: Story = { args: { ...args, error: "סכום לא תקין" }, render: () => <Demo label="סכום לפני מע״מ" value="12" error="סכום לא תקין" /> };
/** FLOW-1453: a comma that is not a thousands separator stays as typed, and the field asks for a decimal point. */
export const DecimalComma: Story = {
  args: { ...args, value: "300,00" },
  render: () => <Demo label="סכום לפני מע״מ" value="300,00" />,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const field = canvas.getByRole("textbox", { name: "סכום לפני מע״מ" });
    await expect(field).toHaveValue("300,00");
    await expect(field).toHaveAttribute("aria-invalid", "true");
    await expect(field).toHaveAccessibleDescription(AMOUNT_COMMA_ERROR);
    await expect(canvas.getByRole("alert")).toHaveTextContent(AMOUNT_COMMA_ERROR);
  },
};
export const LargeAmount: Story = { args: { ...args, value: "9999999.99" }, render: () => <Demo label="תקציב בשקלים, או ריק" value="9999999.99" /> };
export const LongHebrew: Story = { args: { ...args, label: longHebrew }, render: () => <Demo label={longHebrew} value="9999999.99" /> };
/** A percent share: the % sits in the padding, on the same box as an amount (FLOW-363 (4)). */
export const Percent: Story = { args: { ...args, value: "33.3" }, render: () => <PercentDemo label="אחוז" value="33.3" /> };
/** FLOW-1454: a percent takes no comma. It stays as typed, and the field asks for a decimal point. */
export const PercentComma: Story = {
  args: { ...args, value: "6,5" },
  render: () => <PercentDemo label="אחוז" value="6,5" />,
  play: async ({ canvasElement }) => {
    const field = within(canvasElement).getByRole("textbox", { name: "אחוז" });
    await expect(field).toHaveValue("6,5");
    await expect(field).toHaveAccessibleDescription(AMOUNT_COMMA_ERROR);
  },
};
