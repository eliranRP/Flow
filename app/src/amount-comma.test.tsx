// FLOW-1453: a comma that is not a thousands separator is refused and asked about, never dropped. Every money field,
// and every parser behind one.
import { fireEvent, render, screen } from "@testing-library/react";
import { useState } from "react";
import { userEvent } from "storybook/test";
import { describe, expect, it, vi } from "vitest";
import { entryProblems, parseAmountMinor, type EntryDraft } from "./add-entry";
import { amountOf } from "./line-split";
import { searchAmountRange } from "./search";
import { closingPaidDraft } from "./screens/loan-closing-paid-sheet";
import { escrowMinorOfInput } from "./screens/loan-escrow-sheet";
import { loanFieldErrors, loanPreview, type LoanDraft } from "./screens/loan-form";
import { minorOfInput } from "./screens/loan-split-draft";
import { editVerdict } from "./screens/project-investment-sheets";
import { percentVerdict } from "./screens/project-returns-sheets";
import { AMOUNT_COMMA_ERROR } from "./ui/amount-input";
import { ForecastAmountField } from "./ui/forecast-edit-parts";
import { MoneyField } from "./ui/money-field";

// [what is typed or pasted, minor units]
const ACCEPTED: Array<[string, bigint]> = [
  ["300", 30_000n],
  ["300.5", 30_050n],
  ["1500", 150_000n],
  ["1,500", 150_000n],
  ["1,234.50", 123_450n],
  ["12,345,678", 1_234_567_800n],
];
const REFUSED = ["300,00", "12,5", "0,500", "1,23,456", "1.234,50", "300,"];

describe("every app parser", () => {
  const loan: LoanDraft = {
    name: "Example Bank", principal: "120000", rate: "6", term: "120", startDate: "2026-01-01", escrow: "",
    currency: "ILS", payment: null,
  };
  const closing = { principalMinor: 10_000_000_000n, closingPaidMinor: null, currency: "ILS" as const };

  it.each(ACCEPTED)("reads %j as before", (text, minor) => {
    expect(parseAmountMinor(text)).toBe(Number(minor));
    expect(amountOf(text)).toBe(minor);
    expect(minorOfInput(text)).toBe(minor);
    expect(escrowMinorOfInput(text)).toBe(minor);
    expect(closingPaidDraft(text, closing)).toEqual({ ok: true, minor });
    expect(loanPreview({ ...loan, principal: text, term: "1" })).toMatchObject({ status: "ready", insert: { principal_minor: Number(minor) } });
    expect(searchAmountRange(text)?.min).toBe(minor);
  });

  it.each(REFUSED)("refuses %j", (text) => {
    expect(parseAmountMinor(text)).toBeNull();
    expect(amountOf(text)).toBeNull();
    expect(minorOfInput(text)).toBeNull();
    expect(escrowMinorOfInput(text)).toBeNull();
    expect(closingPaidDraft(text, closing)).toEqual({ ok: false, message: AMOUNT_COMMA_ERROR });
    expect(searchAmountRange(text)).toBeNull();
    for (const field of ["principal", "escrow", "payment"] as const) {
      const draft = { ...loan, [field]: text };
      const preview = loanPreview(draft);
      expect(preview.status).not.toBe("ready");
      expect(loanFieldErrors(draft, preview)[field]).toBe(AMOUNT_COMMA_ERROR);
    }
    expect(editVerdict("purchase", { minor: 100n, date: null }, { raw: text, date: "2026-01-01", dateTouched: false }))
      .toEqual({ kind: "hold", message: AMOUNT_COMMA_ERROR });
    expect(percentVerdict(2500, text)).toEqual({ kind: "hold", message: AMOUNT_COMMA_ERROR });
  });

  it("the add-entry form asks for a decimal point, not for a missing amount", () => {
    const draft = { amount: "300,00", direction: "out", payee: "", date: "", method: "cash", cheque: "", projectId: null, categoryId: null };
    expect(entryProblems(draft as unknown as EntryDraft).amount).toBe(AMOUNT_COMMA_ERROR);
  });
});

function Money({ start = "", onValue }: { start?: string; onValue?: (value: string) => void }) {
  const [value, setValue] = useState(start);
  return <MoneyField label="סכום" value={value} onValueChange={(next) => { setValue(next); onValue?.(next); }} />;
}

function Forecast() {
  const [value, setValue] = useState("");
  return <ForecastAmountField value={value} onChange={setValue} mark="₪" sign="−" income={false} label="סכום" />;
}

const FIELDS: Array<[string, () => React.ReactElement]> = [
  ["MoneyField", () => <Money />],
  ["ForecastAmountField", () => <Forecast />],
];

describe.each(FIELDS)("%s", (_name, field) => {
  const input = () => screen.getByRole("textbox", { name: "סכום" });

  it("keeps a typed decimal comma and says to write a point, announced and linked to the field", async () => {
    render(field());
    await userEvent.type(input(), "300,00");
    expect(input()).toHaveValue("300,00");
    expect(screen.getByRole("alert")).toHaveTextContent(AMOUNT_COMMA_ERROR);
    expect(input()).toHaveAttribute("aria-invalid", "true");
    expect(input()).toHaveAccessibleDescription(AMOUNT_COMMA_ERROR);
  });

  it("clears the message once the comma is gone", async () => {
    render(field());
    await userEvent.type(input(), "300,00");
    await userEvent.type(input(), "{Backspace}{Backspace}{Backspace}");
    expect(input()).toHaveValue("300");
    expect(screen.queryByRole("alert")).toBeNull();
    expect(input()).not.toHaveAttribute("aria-invalid");
  });

  it.each([["1,500", false], ["1,234.50", false], ["300,00", true], ["1,00", true]])("pasting %j keeps it (message: %s)", async (pasted, refused) => {
    render(field());
    await userEvent.click(input());
    await userEvent.paste(pasted);
    expect(input()).toHaveValue(pasted);
    expect(screen.queryByRole("alert") != null).toBe(refused);
  });

  it("formats its own commas again as digits are deleted and added, with no message", async () => {
    render(field());
    await userEvent.type(input(), "1500");
    expect(input()).toHaveValue("1,500");
    await userEvent.type(input(), "{Backspace}");
    expect(input()).toHaveValue("150");
    await userEvent.type(input(), "07");
    expect(input()).toHaveValue("15,007");
    // A digit deleted in the middle, before the field's own comma.
    await userEvent.type(input(), "{Backspace}", { initialSelectionStart: 2, initialSelectionEnd: 2 });
    expect(input()).toHaveValue("1,007");
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("takes a comma typed as a thousands separator once its three digits are in", async () => {
    render(field());
    await userEvent.type(input(), "1,500");
    expect(input()).toHaveValue("1,500");
    expect(screen.queryByRole("alert")).toBeNull();
  });
});

describe("MoneyField's value", () => {
  it("is digits for a good amount and the text as typed for a decimal comma", () => {
    const onValue = vi.fn();
    render(<Money onValue={onValue} />);
    const input = screen.getByRole("textbox", { name: "סכום" });
    fireEvent.change(input, { target: { value: "₪1,234.50" } });
    expect(onValue).toHaveBeenLastCalledWith("1234.50");
    fireEvent.change(input, { target: { value: "₪300,00" } });
    expect(onValue).toHaveBeenLastCalledWith("300,00");
  });
});

describe("a paste into the middle of a formatted number", () => {
  it("of digits reformats, with no message", async () => {
    render(<Money start="1000" />);
    const input = screen.getByRole("textbox", { name: "סכום" });
    await userEvent.click(input);
    (input as HTMLInputElement).setSelectionRange(5, 5);
    await userEvent.paste("5");
    expect(input).toHaveValue("10,005");
    expect(screen.queryByRole("alert")).toBeNull();
  });
});
