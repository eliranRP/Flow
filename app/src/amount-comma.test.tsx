// FLOW-1453: a comma that is not a thousands separator is refused and asked about, never dropped. Every money field,
// and every parser behind one.
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { useState } from "react";
import { userEvent } from "storybook/test";
import { describe, expect, it, vi } from "vitest";
import { emptyDraft, entryProblems, parseAmountMinor, type EntryDraft } from "./add-entry";
import { amountOf } from "./line-split";
import { searchAmountRange } from "./search";
import { AddEntryView } from "./screens/add-entry-view";
import { closingPaidDraft } from "./screens/loan-closing-paid-sheet";
import { escrowMinorOfInput } from "./screens/loan-escrow-sheet";
import { loanFieldErrors, loanPreview, type LoanDraft } from "./screens/loan-form";
import { minorOfInput } from "./screens/loan-split-draft";
import { editVerdict } from "./screens/project-investment-sheets";
import { percentVerdict } from "./screens/project-returns-sheets";
import { AMOUNT_COMMA_ERROR, AMOUNT_JOINED_ERROR, AMOUNT_NOT_SAVED, PERCENT_JOINED_ERROR, useAmountEntry } from "./ui/amount-input";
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
const REFUSED = ["300,00", "12,5", "0,500", "1,23,456", "1.234,50", "300,", "300\u066b00"];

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
      .toEqual({ kind: "hold", message: AMOUNT_NOT_SAVED });
    expect(percentVerdict(2500, text)).toEqual({ kind: "hold", message: AMOUNT_NOT_SAVED });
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

function Raw() {
  const [value, setValue] = useState("");
  const entry = useAmountEntry({ value, onValueChange: setValue, format: null });
  const shown = entry.waiting ?? value;
  return (
    <>
      <input aria-label="סכום" value={shown} onChange={(event) => { entry.onChange(event, shown); }} />
      {entry.message != null ? <p role="alert">{entry.message}</p> : null}
      <output data-testid="held">{value}</output>
    </>
  );
}

const FIELDS: Array<[string, () => React.ReactElement]> = [
  ["MoneyField", () => <Money />],
  ["ForecastAmountField", () => <Forecast />],
];

describe.each(FIELDS)("%s", (_name, field) => {
  const input = () => screen.getByRole("textbox", { name: "סכום" });

  it("keeps a typed comma quiet while it can still be thousands, and asks for a point once left", async () => {
    render(field());
    for (const key of "300,00") {
      await userEvent.type(input(), key);
      expect(screen.queryByRole("alert")).toBeNull();
    }
    expect(input()).toHaveValue("300,00");
    expect(input()).not.toHaveAttribute("aria-invalid");
    await userEvent.tab();
    expect(await screen.findByRole("alert")).toHaveTextContent(AMOUNT_COMMA_ERROR);
    expect(input()).toHaveValue("300,00");
    expect(input()).toHaveAttribute("aria-invalid", "true");
    expect(input()).toHaveAccessibleDescription(AMOUNT_COMMA_ERROR);
  });

  it("says nothing at all while a grouped amount is typed by hand", async () => {
    render(field());
    for (const key of "1,500,000") {
      await userEvent.type(input(), key);
      expect(screen.queryByRole("alert")).toBeNull();
    }
    expect(input()).toHaveValue("1,500,000");
  });

  it.each(["0,5", "1,23,4", "1.234,5"])("says at once that %j cannot be thousands", async (typed) => {
    render(field());
    await userEvent.type(input(), typed);
    expect(screen.getByRole("alert")).toHaveTextContent(AMOUNT_COMMA_ERROR);
  });

  it("keeps the text and caret when the comma is taken out, so a point lands where the comma was", async () => {
    render(field());
    await userEvent.click(input());
    await userEvent.paste("300,00");
    await userEvent.type(input(), "{Backspace}", { initialSelectionStart: 4, initialSelectionEnd: 4 });
    expect(input()).toHaveValue("30000");
    expect((input() as HTMLInputElement).selectionStart).toBe(3);
    await userEvent.keyboard(".");
    expect(input()).toHaveValue("300.00");
    expect(screen.queryByRole("alert")).toBeNull();
  });

  const joinDigits = async () => {
    await userEvent.click(input());
    await userEvent.paste("300,00");
    await userEvent.type(input(), "{Backspace}", { initialSelectionStart: 4, initialSelectionEnd: 4 });
  };

  it("does not take the joined digits on blur, Enter or a tap elsewhere: only another edit does", async () => {
    render(field());
    await joinDigits();
    for (const leave of [() => userEvent.tab(), () => userEvent.type(input(), "{Enter}"), () => userEvent.click(document.body)]) {
      await leave();
      await new Promise((resolve) => setTimeout(resolve, 5));
      expect(input()).toHaveValue("30000");
      expect(screen.getByRole("alert")).toHaveTextContent(AMOUNT_JOINED_ERROR);
      expect(input()).toHaveAccessibleDescription(AMOUNT_JOINED_ERROR);
    }
    await userEvent.type(input(), "{Backspace}", { initialSelectionStart: 5, initialSelectionEnd: 5 });
    expect(input()).toHaveValue("3,000");
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("deleting the comma and all after it leaves an accepted amount", async () => {
    render(field());
    await userEvent.click(input());
    await userEvent.paste("300,00");
    await userEvent.type(input(), "{Backspace}", { initialSelectionStart: 3, initialSelectionEnd: 6 });
    expect(input()).toHaveValue("300");
    expect(screen.queryByRole("alert")).toBeNull();
    expect(input()).not.toHaveAttribute("aria-invalid");
  });

  it("deleting a digit of a grouped amount that was refused formats it, with no message", async () => {
    render(field());
    await userEvent.click(input());
    await userEvent.paste("1,2345");
    await userEvent.type(input(), "{Backspace}");
    expect(input()).toHaveValue("1,234");
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it.each([["1,500", false], ["1,234.50", false], ["300,00", true], ["1,00", true]])("pasting %j keeps it (message: %s)", async (pasted, refused) => {
    render(field());
    await userEvent.click(input());
    await userEvent.paste(pasted);
    expect(input()).toHaveValue(pasted);
    expect(screen.queryByRole("alert") != null).toBe(refused);
  });

  it("a paste that changes nothing is not remembered for the next edit", async () => {
    render(field());
    await userEvent.type(input(), "300");
    fireEvent.paste(input(), { clipboardData: { getData: () => "300" } });
    await new Promise((resolve) => setTimeout(resolve, 5));
    fireEvent.change(input(), { target: { value: "12,5" } });
    expect(input()).toHaveValue("12,5");
    expect(screen.getByRole("alert")).toHaveTextContent(AMOUNT_COMMA_ERROR);
  });

  it("a recomposed word with the field's own comma is not a typed comma", () => {
    render(field());
    fireEvent.change(input(), { target: { value: "1500" } });
    fireEvent.input(input(), { target: { value: "1,5005" }, inputType: "insertCompositionText", data: "1,5005" });
    expect(input()).toHaveValue("15,005");
    expect(screen.queryByRole("alert")).toBeNull();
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

/** The browser's undo and redo: the input gets the earlier or later text, with no data. */
const history = (input: HTMLElement, inputType: "historyUndo" | "historyRedo", text: string) =>
  fireEvent.input(input, { target: { value: text }, inputType });

describe.each(FIELDS)("%s with undo and redo", (_name, field) => {
  const input = () => screen.getByRole("textbox", { name: "סכום" });
  const join = async () => {
    await userEvent.click(input());
    await userEvent.paste("300,00");
    await userEvent.type(input(), "{Backspace}", { initialSelectionStart: 4, initialSelectionEnd: 4 });
  };

  it("never take a joined amount: redo of the removal, and undo back onto it after a point", async () => {
    render(field());
    await join();
    history(input(), "historyUndo", "300,00");
    history(input(), "historyRedo", "30000");
    expect(input()).toHaveValue("30000");
    expect(input()).toHaveAccessibleDescription(AMOUNT_JOINED_ERROR);
    await userEvent.type(input(), ".", { initialSelectionStart: 3, initialSelectionEnd: 3 });
    expect(input()).toHaveValue("300.00");
    history(input(), "historyUndo", "30000");
    expect(input()).toHaveValue("30000");
    expect(input()).toHaveAccessibleDescription(AMOUNT_JOINED_ERROR);
    history(input(), "historyRedo", "300.00");
    expect(input()).toHaveValue("300.00");
    expect(screen.queryByRole("alert")).toBeNull();
  });
});

describe("the digits of a refused text", () => {
  const input = () => screen.getByRole("textbox", { name: "סכום" });
  const refused = () => {
    expect(screen.getByRole("alert")).toHaveTextContent(AMOUNT_JOINED_ERROR);
    expect(parseAmountMinor(screen.getByTestId("held").textContent)).toBeNull();
  };
  function Held({ start = "" }: { start?: string }) {
    const [value, setValue] = useState(start);
    return (
      <>
        <MoneyField label="סכום" value={value} onValueChange={setValue} />
        <output data-testid="held">{value}</output>
      </>
    );
  }
  const select = (from: number, to: number) => ({ initialSelectionStart: from, initialSelectionEnd: to });

  it("are not taken when a stored 30,000 is corrected by pasting 300,00, and a point then lands in its place", async () => {
    render(<Held start="30000" />);
    await userEvent.click(input());
    (input() as HTMLInputElement).select();
    await userEvent.paste("300,00");
    await userEvent.type(input(), "{Backspace}", select(4, 4));
    expect(input()).toHaveValue("30000");
    refused();
    expect((input() as HTMLInputElement).selectionStart).toBe(3);
    await userEvent.type(input(), ".", select(3, 3));
    expect(input()).toHaveValue("300.00");
    expect(screen.getByTestId("held")).toHaveTextContent("300.00");
  });

  it.each(["a", " ", "/", "-", "ץ"])("are not taken by %j typed after the comma is gone, or over it", async (key) => {
    render(<Held />);
    await userEvent.click(input());
    await userEvent.paste("300,00");
    await userEvent.type(input(), key, select(3, 4));
    refused();
    expect(input()).toHaveValue(`300${key}00`);
    await userEvent.type(input(), "{Backspace}", select(4, 4));
    refused();
    expect(input()).toHaveValue("30000");
  });

  it("are not taken when two commas come out one at a time", async () => {
    render(<Held />);
    await userEvent.click(input());
    await userEvent.paste("1,23,456");
    await userEvent.type(input(), "{Backspace}", select(2, 2));
    await userEvent.type(input(), "{Backspace}", select(4, 4));
    expect(input()).toHaveValue("123456");
    refused();
  });

  it("need one more edit after a stray comma is put into a good amount and taken out", async () => {
    render(<Held start="1500" />);
    await userEvent.type(input(), ",", select(3, 3));
    await userEvent.type(input(), "{Backspace}", select(4, 4));
    expect(input()).toHaveValue("1,500");
    refused();
    await userEvent.type(input(), "{Backspace}", select(5, 5));
    expect(input()).toHaveValue("150");
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("are taken when the whole text is pasted again", async () => {
    render(<Held />);
    await userEvent.click(input());
    await userEvent.paste("300,00");
    (input() as HTMLInputElement).select();
    await userEvent.paste("30,000");
    expect(screen.getByTestId("held")).toHaveTextContent("30000");
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("are not taken when a keyboard rewrites the whole text without the comma", async () => {
    render(<Held />);
    await userEvent.click(input());
    await userEvent.paste("300,00");
    fireEvent.input(input(), { target: { value: "30000" }, inputType: "insertReplacementText", data: "30000" });
    refused();
  });

  it("stay refused when the field is drawn again with the refused text", async () => {
    render(<Held start="300,00" />);
    await userEvent.type(input(), "{Backspace}", select(4, 4));
    refused();
  });

  it("are forgotten when the value is set from outside", async () => {
    function Reset() {
      const [value, setValue] = useState("");
      return (
        <>
          <MoneyField label="סכום" value={value} onValueChange={setValue} />
          <button type="button" onClick={() => { setValue("5"); }}>איפוס</button>
        </>
      );
    }
    render(<Reset />);
    await userEvent.click(input());
    await userEvent.paste("300,00");
    await userEvent.click(screen.getByRole("button", { name: "איפוס" }));
    await userEvent.type(input(), "0000", select(1, 1));
    expect(input()).toHaveValue("50,000");
    await userEvent.type(input(), "{Backspace}", select(6, 6));
    await userEvent.clear(input());
    await userEvent.type(input(), "30000");
    expect(input()).toHaveValue("30,000");
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("are taken at once from the front of a raw amount, which joins nothing", () => {
    render(<Raw />);
    fireEvent.input(input(), { target: { value: "12,500" }, inputType: "insertFromPaste", data: "12,500" });
    fireEvent.input(input(), { target: { value: ",500" }, inputType: "deleteContentForward" });
    fireEvent.input(input(), { target: { value: "500" }, inputType: "deleteContentForward" });
    expect(screen.queryByRole("alert")).toBeNull();
    expect(screen.getByTestId("held")).toHaveTextContent("500");
  });

  it('refuses ",50" with its comma taken out', () => {
    render(<Raw />);
    fireEvent.input(input(), { target: { value: ",50" }, inputType: "insertFromPaste", data: ",50" });
    fireEvent.input(input(), { target: { value: "50" }, inputType: "deleteContentBackward" });
    refused();
  });
});

it("a percent's message does not call it a sum", () => {
  render(<MoneyField label="אחוז" value="300,00" percent onValueChange={() => undefined} />);
  const field = screen.getByRole("textbox", { name: "אחוז" });
  fireEvent.input(field, { target: { value: "30000" }, inputType: "deleteContentBackward" });
  expect(field).toHaveAccessibleDescription(PERCENT_JOINED_ERROR);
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

describe("a form around a joined amount", () => {
  function Form({ onSave }: { onSave: (minor: bigint) => void }) {
    const [value, setValue] = useState("");
    return (
      <form
        onSubmit={(event) => {
          event.preventDefault();
          const minor = minorOfInput(value);
          if (minor != null) onSave(minor);
        }}
      >
        <MoneyField label="סכום" value={value} onValueChange={setValue} />
        <button type="submit">שמירה</button>
      </form>
    );
  }

  it("saves nothing however often it is sent, and saves once a point is typed", async () => {
    const onSave = vi.fn();
    render(<Form onSave={onSave} />);
    const input = screen.getByRole("textbox", { name: "סכום" });
    const button = screen.getByRole("button", { name: "שמירה" });
    await userEvent.click(input);
    await userEvent.paste("300,00");
    await userEvent.type(input, "{Backspace}", { initialSelectionStart: 4, initialSelectionEnd: 4 });
    await userEvent.dblClick(button);
    await userEvent.click(button);
    await userEvent.type(input, "{Enter}{Enter}");
    expect(onSave).not.toHaveBeenCalled();
    await userEvent.type(input, ".", { initialSelectionStart: 3, initialSelectionEnd: 3 });
    await userEvent.click(button);
    expect(onSave).toHaveBeenCalledExactlyOnceWith(30_000n);
  });
});

it("the add-entry field announces its comma message as it appears", () => {
  const draft = { ...emptyDraft(null, "01/01/2027"), amount: "300,00" };
  render(
    <AddEntryView
      kind="cash" edit={draft} onDraftChange={() => undefined} projects={[]} categories={[]} formatMoney={String}
      onClose={() => undefined} onSave={() => undefined} onAddProject={() => Promise.resolve("p")} onAddCategory={() => Promise.resolve("c")}
    />,
  );
  expect(screen.getByRole("alert")).toHaveTextContent(AMOUNT_COMMA_ERROR);
});

it("the add-entry field does not take the joined digits either", async () => {
  function Add({ onSave }: { onSave: (amount: string) => void }) {
    const [draft, setDraft] = useState({ ...emptyDraft(null, "01/01/2027"), amount: "" });
    return (
      <AddEntryView
        kind="cash" edit={draft} onDraftChange={setDraft} projects={[]} categories={[]} formatMoney={String}
        onClose={() => undefined} onSave={(next) => { onSave(next.amount); }} onAddProject={() => Promise.resolve("p")} onAddCategory={() => Promise.resolve("c")}
      />
    );
  }
  const onSave = vi.fn();
  render(<Add onSave={onSave} />);
  const input = screen.getByRole("textbox", { name: "סכום" });
  await userEvent.click(input);
  await userEvent.paste("300,00");
  await userEvent.type(input, "{Backspace}", { initialSelectionStart: 4, initialSelectionEnd: 4 });
  expect(input).toHaveValue("30000");
  expect(input).toHaveAccessibleDescription(AMOUNT_JOINED_ERROR);
  await userEvent.click(screen.getByRole("button", { name: "שמירת ההוצאה" }));
  expect(input).toHaveAccessibleDescription(AMOUNT_JOINED_ERROR);
  expect(onSave).not.toHaveBeenCalled();
  await userEvent.type(input, ".", { initialSelectionStart: 3, initialSelectionEnd: 3 });
  expect(input).toHaveValue("300.00");
  expect(input).toHaveAttribute("aria-invalid", "false");
});

// The add form writes no commas, so a refused text reached by deleting a digit is the person's too.
describe.each([
  ["300,000 cut to 300,00", "30000", async (input: HTMLElement) => { await userEvent.type(input, "300,000{Backspace}"); }],
  ["1,500 cut to 1,50", "150", async (input: HTMLElement) => { await userEvent.type(input, "1,500{Backspace}"); }],
  ["15,005 cut back to 15,00", "1500", async (input: HTMLElement) => {
    await userEvent.click(input);
    await userEvent.paste("15,00");
    await userEvent.type(input, "5{Backspace}");
  }],
] as const)("the add form after %s, then the comma taken out", (_what, joined, edit) => {
  it("does not take the joined digits", async () => {
    const onSave = vi.fn();
    function Add() {
      const [draft, setDraft] = useState<EntryDraft>({ ...emptyDraft(null, "01/01/2027"), payee: "Example Supplier", categoryId: "c1" });
      return (
        <AddEntryView
          kind="cash" edit={draft} onDraftChange={setDraft} projects={[]} categories={[{ id: "c1", name: "חומרים", kind: "expense" }]} formatMoney={String}
          onClose={() => undefined} onSave={() => { onSave(draft.amount); }} onAddProject={() => Promise.resolve("p")} onAddCategory={() => Promise.resolve("c")}
        />
      );
    }
    render(<Add />);
    const input: HTMLInputElement = screen.getByRole("textbox", { name: "סכום" });
    const save = screen.getByRole("button", { name: "שמירת ההוצאה" });
    await edit(input);
    await userEvent.click(save);
    // The message for a typed comma comes a step after the tap.
    await waitFor(() => { expect(input).toHaveAccessibleDescription(AMOUNT_COMMA_ERROR); });
    const at = input.value.indexOf(",") + 1;
    await userEvent.type(input, "{Backspace}", { initialSelectionStart: at, initialSelectionEnd: at });
    expect(input).toHaveValue(joined);
    expect(input).toHaveAccessibleDescription(AMOUNT_JOINED_ERROR);
    await userEvent.click(save);
    expect(onSave).not.toHaveBeenCalled();
  });
});

// What decision 0285 says of cutting an amount back one Backspace at a time.
describe("an amount cut back one Backspace at a time", () => {
  const backspace = async (input: HTMLElement, times: number) => {
    for (let i = 0; i < times; i += 1) await userEvent.type(input, "{Backspace}");
  };

  it("300,00 passes through 300, so its 300 waits", async () => {
    render(<Money />);
    const input = screen.getByRole("textbox", { name: "סכום" });
    await userEvent.click(input);
    await userEvent.paste("300,00");
    await backspace(input, 3);
    expect(input).toHaveValue("300");
    expect(input).toHaveAccessibleDescription(AMOUNT_JOINED_ERROR);
  });

  it.each([["a field that writes its commas", <Money />, false], ["the add form's field", <Raw />, true]] as const)("1,500 down to 1 in %s", async (_what, field, waits) => {
    render(field);
    const input = screen.getByRole("textbox", { name: "סכום" });
    await userEvent.type(input, "1,500");
    await backspace(input, waits ? 4 : 3);
    expect(input).toHaveValue("1");
    expect(screen.queryByRole("alert") != null).toBe(waits);
  });
});
