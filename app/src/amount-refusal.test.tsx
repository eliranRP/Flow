// FLOW-1454: a percent takes no comma. FLOW-1455: no amount or percent takes a second decimal point. Both keep the
// text as typed, say why, and save nothing.
import { fireEvent, render, screen } from "@testing-library/react";
import { useState } from "react";
import { userEvent } from "storybook/test";
import { describe, expect, it, vi } from "vitest";
import { emptyDraft, entryProblems, parseAmountMinor, type EntryDraft } from "./add-entry";
import { amountOf, percentOf } from "./line-split";
import { formatDraft } from "./project-next-edit";
import { searchAmountRange } from "./search";
import { AddEntryView } from "./screens/add-entry-view";
import { closingPaidDraft } from "./screens/loan-closing-paid-sheet";
import { escrowMinorOfInput } from "./screens/loan-escrow-sheet";
import { ratePpmOfInput } from "./screens/loan-detail-data";
import { loanFieldErrors, loanPreview, type LoanDraft } from "./screens/loan-form";
import { minorOfInput } from "./screens/loan-split-draft";
import { percentToUnits } from "./screens/member-report-sheets";
import { signedBp } from "./screens/member-report-forecast-format";
import { editVerdict } from "./screens/project-investment-sheets";
import { percentVerdict } from "./screens/project-returns-sheets";
import {
  AMOUNT_COMMA_ERROR, AMOUNT_CUT_ERROR, AMOUNT_JOINED_ERROR, AMOUNT_NOT_SAVED, AMOUNT_POINTS_ERROR, PERCENT_CUT_ERROR,
  PERCENT_JOINED_ERROR,
} from "./ui/amount-input";
import { ForecastAmountField } from "./ui/forecast-edit-parts";
import { MoneyField, PercentField } from "./ui/money-field";

const loan: LoanDraft = {
  name: "Example Bank", principal: "120000", rate: "6", term: "120", startDate: "2026-01-01", escrow: "",
  currency: "ILS", payment: null,
};

describe("every percent parser", () => {
  it.each(["6,5", "33,33", "6,875", "1,000", ",5", "6,", "6\u066b5", "6.5.5", "1.2.", "..5"])("refuses %j", (text) => {
    expect(ratePpmOfInput(text)).toBeNull();
    expect(percentOf(text)).toBeNull();
    expect(percentToUnits(text, 4, 10_000, 1_000_000)).toBeNull();
    expect(signedBp(text, -2000, 10_000)).toBeNull();
    const draft = { ...loan, rate: text };
    expect(loanPreview(draft).status).not.toBe("ready");
    const comma = /[,\u066b]/.test(text);
    expect(loanFieldErrors(draft, loanPreview(draft)).rate).toBe(comma ? AMOUNT_COMMA_ERROR : AMOUNT_POINTS_ERROR);
  });
});

describe("every amount parser", () => {
  const closing = { principalMinor: 10_000_000_000n, closingPaidMinor: null, currency: "ILS" as const };

  it.each(["1.234.50", "1..5", "300.00.", "1,500.5.", "..5", "1.2.3"])("refuses the second point of %j", (text) => {
    expect(parseAmountMinor(text)).toBeNull();
    expect(amountOf(text)).toBeNull();
    expect(minorOfInput(text)).toBeNull();
    expect(escrowMinorOfInput(text)).toBeNull();
    expect(searchAmountRange(text)).toBeNull();
    expect(closingPaidDraft(text, closing)).toEqual({ ok: false, message: AMOUNT_POINTS_ERROR });
    for (const field of ["principal", "escrow", "payment"] as const) {
      const draft = { ...loan, [field]: text };
      const preview = loanPreview(draft);
      expect(preview.status).not.toBe("ready");
      expect(loanFieldErrors(draft, preview)[field]).toBe(AMOUNT_POINTS_ERROR);
    }
    expect(editVerdict("value", { minor: 100n, date: null }, { raw: text, date: "2026-01-01", dateTouched: false }))
      .toEqual({ kind: "hold", message: AMOUNT_NOT_SAVED });
    expect(percentVerdict(2500, text)).toEqual({ kind: "hold", message: AMOUNT_NOT_SAVED });
    expect(entryProblems({ ...emptyDraft(null, "01/01/2027"), amount: text } as EntryDraft).amount).toBe(AMOUNT_POINTS_ERROR);
  });

  it.each([["1.234.50", "1.234.50"], ["1..5", "1..5"], ["₪1.2.3", "1.2.3"], ["1234.505", "1,234.50"]])("formatDraft(%j) is %j", (typed, shown) => {
    expect(formatDraft(typed)).toBe(shown);
  });
});

function Percent({ start = "", decimals = 1 }: { start?: string; decimals?: number }) {
  const [value, setValue] = useState(start);
  return (
    <>
      <PercentField label="אחוז" value={value} decimals={decimals} onValueChange={setValue} />
      <output data-testid="held">{value}</output>
    </>
  );
}

function Money({ start = "" }: { start?: string }) {
  const [value, setValue] = useState(start);
  return (
    <>
      <MoneyField label="סכום" value={value} onValueChange={setValue} />
      <output data-testid="held">{value}</output>
    </>
  );
}

function Forecast({ start = "" }: { start?: string }) {
  const [value, setValue] = useState(start);
  return (
    <>
      <ForecastAmountField value={value} onChange={setValue} mark="₪" sign="−" income={false} label="סכום" />
      <output data-testid="held">{value}</output>
    </>
  );
}

const input = () => screen.getByRole<HTMLInputElement>("textbox");
const held = () => screen.getByTestId("held").textContent;
const select = (from: number, to = from) => ({ initialSelectionStart: from, initialSelectionEnd: to });
const paste = async (text: string) => {
  await userEvent.click(input());
  input().select();
  await userEvent.paste(text);
};
const says = (text: string) => {
  expect(screen.getByRole("alert")).toHaveTextContent(text);
  expect(input()).toHaveAccessibleDescription(text);
  expect(input()).toHaveAttribute("aria-invalid", "true");
};
const silent = () => {
  expect(screen.queryByRole("alert")).toBeNull();
  expect(input()).not.toHaveAttribute("aria-invalid");
};

describe("PercentField", () => {
  it.each(["6,5", "33,33", "6,875", "1,000"])("keeps a pasted %j and asks for a point at once", async (text) => {
    render(<Percent />);
    await paste(text);
    expect(input()).toHaveValue(text);
    expect(held()).toBe(text);
    says(AMOUNT_COMMA_ERROR);
  });

  it("says so as soon as the comma is typed, and does not take 65 when it is taken out", async () => {
    render(<Percent />);
    await userEvent.type(input(), "6,");
    says(AMOUNT_COMMA_ERROR);
    await userEvent.keyboard("5");
    await userEvent.type(input(), "{Backspace}", select(2));
    expect(input()).toHaveValue("65");
    expect(percentOf(held())).toBeNull();
    says(PERCENT_JOINED_ERROR);
    await userEvent.type(input(), "a", select(1));
    await userEvent.type(input(), "{Backspace}", select(2));
    says(PERCENT_JOINED_ERROR);
    await userEvent.type(input(), ".", select(1));
    expect(input()).toHaveValue("6.5");
    expect(held()).toBe("6.5");
    silent();
  });

  it("keeps a second point and says to leave one", async () => {
    render(<Percent start="6.5" />);
    await userEvent.type(input(), ".", select(3));
    expect(input()).toHaveValue("6.5.");
    says(AMOUNT_POINTS_ERROR);
    expect(percentOf(held())).toBeNull();
    await userEvent.type(input(), "{Backspace}", select(4));
    expect(held()).toBe("6.5");
    silent();
  });

  it("does not cut what is left when a point is taken out of 6.5.5", async () => {
    render(<Percent />);
    await paste("6.5.5");
    await userEvent.type(input(), "{Backspace}", select(4));
    expect(input()).toHaveValue("6.55");
    expect(percentOf(held())).toBeNull();
    says(PERCENT_CUT_ERROR);
    await userEvent.type(input(), "{Backspace}", select(4));
    expect(held()).toBe("6.5");
    silent();
  });
});

describe.each([
  ["MoneyField", (start?: string) => <Money start={start} />],
  ["ForecastAmountField", (start?: string) => <Forecast start={start} />],
] as const)("%s and a second point", (_name, field) => {
  it.each(["1.234.50", "1..5", "1,500.5.", "0.1.2"])("keeps a pasted %j whole", async (text) => {
    render(field());
    await paste(text);
    expect(input()).toHaveValue(text);
    expect(held()).toBe(text);
    says(AMOUNT_POINTS_ERROR);
  });

  it("takes a point typed by accident out in one edit, wherever it went", async () => {
    render(field("300.50"));
    for (const [at, typed] of [[6, "300.50."], [0, ".300.50"], [4, "300..50"]] as const) {
      await userEvent.type(input(), ".", select(at));
      expect(input()).toHaveValue(typed);
      says(AMOUNT_POINTS_ERROR);
      await userEvent.type(input(), "{Backspace}", select(at + 1));
      expect(input()).toHaveValue("300.50");
      expect(held()).toBe("300.50");
      silent();
    }
  });

  it("does not cut what is left to two decimals when the second point goes", async () => {
    render(field());
    await paste("1.234.50");
    await userEvent.type(input(), "{Backspace}", select(6));
    expect(input()).toHaveValue("1.23450");
    expect(minorOfInput(held())).toBeNull();
    says(AMOUNT_CUT_ERROR);
  });

  it("takes 1234.50 once the first point is taken out", async () => {
    render(field());
    await paste("1.234.50");
    await userEvent.type(input(), "{Backspace}", select(2));
    expect(minorOfInput(held())).toBe(123_450n);
    silent();
  });

  it("still holds a refused comma's digits through points typed and taken out", async () => {
    render(field());
    await paste("300,00");
    await userEvent.type(input(), "{Backspace}", select(4));
    await userEvent.type(input(), "..", select(5));
    says(AMOUNT_POINTS_ERROR);
    await userEvent.type(input(), "{Backspace}", select(7));
    await userEvent.type(input(), "{Backspace}", select(6));
    expect(input()).toHaveValue("30000");
    expect(minorOfInput(held())).toBeNull();
    says(AMOUNT_JOINED_ERROR);
  });

  it("holds the digits of every refused text, not only the last", async () => {
    render(field());
    await paste("300,00");
    await userEvent.type(input(), ".", select(3));
    await userEvent.type(input(), "{Backspace}", select(5));
    await userEvent.type(input(), "{Backspace}", select(4));
    expect(input()).toHaveValue("30000");
    expect(minorOfInput(held())).toBeNull();
  });

  it("starts over when a digit is typed into the emptied field, by a composing keyboard too", async () => {
    render(field());
    await paste("1,50");
    await userEvent.type(input(), "{Backspace}", select(2));
    await userEvent.clear(input());
    await paste("1,");
    await userEvent.clear(input());
    fireEvent.input(input(), { target: { value: "1" }, inputType: "insertCompositionText", data: "1" });
    expect(held()).toBe("1");
    silent();
  });
});

it("the add form keeps a second point, says why and saves nothing", async () => {
  const onSave = vi.fn();
  function Add() {
    const [draft, setDraft] = useState<EntryDraft>({ ...emptyDraft(null, "01/01/2027"), payee: "Example Supplier", categoryId: "c1" });
    return (
      <AddEntryView
        kind="cash" edit={draft} onDraftChange={setDraft} projects={[]} categories={[{ id: "c1", name: "חומרים", kind: "expense" }]} formatMoney={String}
        onClose={() => undefined} onSave={onSave} onAddProject={() => Promise.resolve("p")} onAddCategory={() => Promise.resolve("c")}
      />
    );
  }
  render(<Add />);
  const amount = screen.getByRole("textbox", { name: "סכום" });
  await userEvent.click(amount);
  await userEvent.paste("1.234.50");
  expect(amount).toHaveValue("1.234.50");
  expect(amount).toHaveAccessibleDescription(AMOUNT_POINTS_ERROR);
  await userEvent.click(screen.getByRole("button", { name: "שמירת ההוצאה" }));
  expect(onSave).not.toHaveBeenCalled();
});
