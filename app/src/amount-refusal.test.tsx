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
    expect(entryProblems({ ...emptyDraft(null, "01/01/2027"), amount: text }).amount).toBe(AMOUNT_POINTS_ERROR);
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

// Every separator taken out of a refused text joins its digits: nothing was accepted, so nothing is taken.
describe.each([
  ["MoneyField", () => <Money />],
  ["ForecastAmountField", () => <Forecast />],
] as const)("%s with both separators taken out", (_name, field) => {
  it.each([
    ["1.234.50", [6, 2], "123450"],
    ["1.234,50", [6, 2], "123450"],
  ] as const)("does not take the joined digits of %j", async (text, cuts, joined) => {
    render(field());
    await paste(text);
    for (const at of cuts) await userEvent.type(input(), "{Backspace}", select(at));
    expect(input().value.replaceAll(",", "")).toBe(joined);
    expect(minorOfInput(held())).toBeNull();
    says(AMOUNT_JOINED_ERROR);
    await userEvent.type(input(), ".", select(4));
    expect(minorOfInput(held())).toBe(123_450n);
    silent();
  });

  it("does not take them out of a text that waits for its decimals, a digit typed into it", async () => {
    render(field());
    await paste("1.234,50");
    await userEvent.type(input(), "0", { initialSelectionStart: 5, initialSelectionEnd: 6 });
    says(AMOUNT_CUT_ERROR);
    await userEvent.type(input(), "{Backspace}", select(2));
    expect(input().value.replaceAll(",", "")).toBe("1234050");
    expect(minorOfInput(held())).toBeNull();
    says(AMOUNT_JOINED_ERROR);
  });

  it("does not take them when one edit takes a point and leaves a trailing one", async () => {
    render(field());
    await paste("300.50.");
    await userEvent.type(input(), "{Backspace}", select(4));
    expect(minorOfInput(held())).toBeNull();
    says(AMOUNT_CUT_ERROR);
  });

  it("does not take them when a leading zero would be dropped", async () => {
    render(field());
    await paste("0.1.23");
    await userEvent.type(input(), "{Backspace}", select(4));
    await userEvent.type(input(), "{Backspace}", select(2));
    expect(minorOfInput(held())).toBeNull();
  });

  it("still takes an accepted amount whose point is deleted", async () => {
    render(field());
    await paste("12.50");
    await userEvent.type(input(), "{Backspace}", select(3));
    expect(minorOfInput(held())).toBe(125_000n);
    silent();
  });

  // The memory of a refused text outlives an emptied field and an undo back to an accepted amount.
  it("still holds them after the field is emptied and a keyboard puts them back", async () => {
    render(field());
    await paste("300,00");
    await userEvent.type(input(), "{Backspace}", select(4));
    await userEvent.clear(input());
    fireEvent.input(input(), { target: { value: "30000" }, inputType: "insertReplacementText", data: "30000" });
    expect(minorOfInput(held())).toBeNull();
    says(AMOUNT_JOINED_ERROR);
  });

  it("still holds them after an undo to an accepted amount", async () => {
    render(field());
    await paste("300,00");
    fireEvent.input(input(), { target: { value: "5" }, inputType: "historyUndo" });
    expect(held()).toBe("5");
    fireEvent.input(input(), { target: { value: "30000" }, inputType: "insertReplacementText", data: "30000" });
    expect(minorOfInput(held())).toBeNull();
  });

  it.each(["1.234,50", "300.,00"])("does not ask %j to add a point once its comma is out", async (text) => {
    render(field());
    await paste(text);
    await userEvent.type(input(), "{Backspace}", select(text.indexOf(",") + 1));
    says(AMOUNT_CUT_ERROR);
  });

  it.each([["1,500.00 ש.ח", 150_000n], ["500 ש\"ח.", 50_000n]] as const)("takes %j, a currency word after it", async (text, minor) => {
    render(field());
    await paste(text);
    expect(minorOfInput(held())).toBe(minor);
    silent();
  });

  it("a digit typed after a pasted currency word makes the amount the screen shows", async () => {
    render(field());
    await paste("1,500.00 ש.ח");
    await userEvent.type(input(), "5", select(input().value.length));
    expect(input()).toHaveValue("1,500.00");
    expect(minorOfInput(held())).toBe(150_000n);
  });

  it("refuses a second point typed after the digits, whatever letter follows it", async () => {
    render(field());
    await paste("300.50");
    await userEvent.type(input(), ".", select(6));
    await userEvent.type(input(), "a", select(7));
    says(AMOUNT_POINTS_ERROR);
    expect(minorOfInput(held())).toBeNull();
  });
});

// The add form keeps the text as it is, and takes no currency word.
it.each(["1,500.00 ש.ח", "1,500.00 ש.ח5", "1.234.50 ש.ח"])("the add form refuses %j", (text) => {
  expect(parseAmountMinor(text)).toBeNull();
});

describe.each(["1.234.50", "1.234,50"])("the add form with both separators of %j taken out", (text) => {
  it("does not take the joined digits", async () => {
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
    const amount = screen.getByRole<HTMLInputElement>("textbox", { name: "סכום" });
    await userEvent.click(amount);
    await userEvent.paste(text);
    await userEvent.type(amount, "{Backspace}", select(6));
    expect(amount).toHaveAccessibleDescription(AMOUNT_CUT_ERROR);
    await userEvent.type(amount, "{Backspace}", select(2));
    expect(amount).toHaveValue("123450");
    expect(amount).toHaveAccessibleDescription(AMOUNT_JOINED_ERROR);
    await userEvent.click(screen.getByRole("button", { name: "שמירת ההוצאה" }));
    expect(onSave).not.toHaveBeenCalled();
  });
});

describe("PercentField with both separators taken out", () => {
  it("does not take 65 from 6.5. in one edit", async () => {
    render(<Percent />);
    await paste("6.5.");
    await userEvent.type(input(), "{Backspace}", select(2));
    expect(input()).toHaveValue("65.");
    expect(percentOf(held())).toBeNull();
    says(PERCENT_CUT_ERROR);
    await userEvent.type(input(), "{Backspace}", select(3));
    expect(input()).toHaveValue("65");
    expect(percentOf(held())).toBeNull();
    says(PERCENT_JOINED_ERROR);
  });
});

// A figure the add form cannot take ("150.500") is no different amount: the refused digits are still held after it.
it("the add form's three decimals do not forget a refused text", () => {
  function Add() {
    const [draft, setDraft] = useState<EntryDraft>(emptyDraft(null, "01/01/2027"));
    return (
      <>
        <AddEntryView
          kind="cash" edit={draft} onDraftChange={setDraft} projects={[]} categories={[]} formatMoney={String}
          onClose={() => undefined} onSave={() => undefined} onAddProject={() => Promise.resolve("p")} onAddCategory={() => Promise.resolve("c")}
        />
        <output data-testid="held">{draft.amount}</output>
      </>
    );
  }
  render(<Add />);
  const amount = screen.getByRole("textbox", { name: "סכום" });
  fireEvent.input(amount, { target: { value: "15,00" }, inputType: "insertFromPaste", data: "15,00" });
  fireEvent.input(amount, { target: { value: "150.500" }, inputType: "insertText", data: "5" });
  fireEvent.input(amount, { target: { value: "1500" }, inputType: "deleteContentBackward" });
  expect(parseAmountMinor(held())).toBeNull();
});

// A leading zero says nothing, so deleting it from the joined digits takes nothing: "0,75" is never 75.
describe("a leading zero deleted from the joined digits", () => {
  const remove = (at: number) => userEvent.type(input(), "{Backspace}", select(at));

  it("does not take 75 from a percent's 0,75, and takes 75 typed into the emptied field", async () => {
    render(<Percent decimals={4} />);
    await paste("0,75");
    await remove(2);
    await remove(1);
    expect(input()).toHaveValue("75");
    expect(percentOf(held())).toBeNull();
    says(PERCENT_JOINED_ERROR);
    await userEvent.clear(input());
    await userEvent.type(input(), "75");
    expect(held()).toBe("75");
    silent();
  });

  it.each([
    ["MoneyField", () => <Money />],
    ["ForecastAmountField", () => <Forecast />],
  ] as const)("does not take 50 from 0,50 or 123 from 0.1.23 in %s", async (_name, field) => {
    render(field());
    await paste("0,50");
    await remove(2);
    await remove(1);
    expect(input()).toHaveValue("50");
    expect(minorOfInput(held())).toBeNull();
    await paste("0.1.23");
    // The second point, the first, then the zero before them.
    await remove(4);
    await remove(2);
    if (input().value.startsWith("0")) await remove(1);
    expect(input()).toHaveValue("123");
    expect(minorOfInput(held())).toBeNull();
  });

  it.each(["0.5", "0", "0.50"])("still takes %j", async (text) => {
    render(<Money />);
    await userEvent.type(input(), text);
    expect(held()).toBe(text);
    silent();
  });

  it.each([["0,50", [2, 1], "50"], ["0.1.23", [4, 2, 1], "123"]] as const)("does not take %j's digits in the add form", async (text, cuts, shown) => {
    function Add() {
      const [draft, setDraft] = useState<EntryDraft>(emptyDraft(null, "01/01/2027"));
      return (
        <>
          <AddEntryView
            kind="cash" edit={draft} onDraftChange={setDraft} projects={[]} categories={[]} formatMoney={String}
            onClose={() => undefined} onSave={() => undefined} onAddProject={() => Promise.resolve("p")} onAddCategory={() => Promise.resolve("c")}
          />
          <output data-testid="held">{draft.amount}</output>
        </>
      );
    }
    render(<Add />);
    const amount = screen.getByRole<HTMLInputElement>("textbox", { name: "סכום" });
    await userEvent.click(amount);
    await userEvent.paste(text);
    for (const at of cuts) await userEvent.type(amount, "{Backspace}", select(at));
    expect(amount).toHaveValue(shown);
    expect(parseAmountMinor(held())).toBeNull();
    expect(amount).toHaveAccessibleDescription(AMOUNT_JOINED_ERROR);
  });
});
