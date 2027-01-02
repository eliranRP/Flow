// Every order of single-character deletions out of a refused text: none of them ends with its digits taken as one
// number ("0,75" as 75, "1.234.50" as 123450). FLOW-1453 to FLOW-1455.
import { parseDecimalHalfEven, ungroupAmount } from "@flow/shared";
import { cleanup, fireEvent, render } from "@testing-library/react";
import { useState } from "react";
import { describe, expect, it } from "vitest";
import { formatDraft } from "./project-next-edit";
import { useAmountEntry } from "./ui/amount-input";
import { ForecastAmountField } from "./ui/forecast-edit-parts";
import { MoneyField, PercentField } from "./ui/money-field";

type Field = (props: { value: string; onChange: (next: string) => void }) => React.ReactElement;

const MONEY: Field = ({ value, onChange }) => <MoneyField label="סכום" value={value} onValueChange={onChange} />;
const PERCENT: Field = ({ value, onChange }) => <PercentField label="אחוז" value={value} decimals={4} onValueChange={onChange} />;
const FORECAST: Field = ({ value, onChange }) => <ForecastAmountField value={value} onChange={onChange} mark="₪" sign="−" income={false} label="סכום" />;

/** The add form's amount: the text kept as typed. */
const ADD: Field = function Add({ value, onChange }) {
  const entry = useAmountEntry({ value, onValueChange: onChange, format: null, keeps: formatDraft });
  const shown = entry.waiting ?? value;
  return (
    <input value={shown} aria-invalid={entry.message != null} onPaste={entry.onPaste} onChange={(event) => { entry.onChange(event, shown); }} />
  );
};

/** What a screen would save from the held text, as a number without the zeros that add nothing; null for nothing. */
function saved(held: string, percent: boolean): string | null {
  const plain = percent ? held.trim() : ungroupAmount(held);
  if (plain == null || !/^(\d+(\.\d*)?|\.\d+)$/.test(plain)) return null;
  const scale = percent ? 4 : 2;
  const [, fraction = ""] = plain.split(".");
  if (fraction.length > scale) return null;
  return String(parseDecimalHalfEven(plain.startsWith(".") ? `0${plain}` : plain.replace(/\.$/, ""), 4));
}

/** A separator with a digit on each side: the only kind whose removal joins digits into another number. */
const JOINABLE = /\d\D*[.,]\D*\d/;

/** The digits of a text run together, as the number they would make. */
const joined = (text: string) => String(parseDecimalHalfEven(text.replace(/\D/g, "") || "0", 4));

function draw(Field: Field) {
  let held = "";
  function Harness() {
    const [value, setValue] = useState("");
    held = value;
    return <Field value={value} onChange={setValue} />;
  }
  // querySelector, not a role query: this runs thousands of times.
  const input = render(<Harness />).container.querySelector("input");
  if (input == null) throw new Error("no input");
  return {
    input,
    held: () => held,
    edit: (next: string, inputType: string, data: string | null = null) => { fireEvent.input(input, { target: { value: next }, inputType, data }); },
  };
}

/**
 * Walks every order of deletions, each state once. A state is what shows, what is held and what has been refused since
 * a take.
 */
function walk(Field: Field, refusedText: string, percent: boolean): string[] {
  const seen = new Set<string>();
  const broken: string[] = [];
  const visit = (path: string[]) => {
    const field = draw(Field);
    field.edit(refusedText, "insertFromPaste", refusedText);
    let refused = new Set<string>();
    const note = () => {
      const value = saved(field.held(), percent);
      if (value == null) {
        const shown = field.input.value;
        if (field.input.getAttribute("aria-invalid") === "true" && JOINABLE.test(shown)) refused.add(joined(shown));
        return;
      }
      if (value !== "0" && refused.has(value)) broken.push(`${refusedText} → ${path.join(" → ")} takes ${field.held()}`);
      refused = new Set();
    };
    note();
    for (const next of path) {
      field.edit(next, "deleteContentBackward");
      note();
    }
    const shown = field.input.value;
    const key = JSON.stringify([shown, field.held(), [...refused].sort()]);
    cleanup();
    if (seen.has(key) || broken.length > 2) return;
    seen.add(key);
    const nexts = new Set(Array.from({ length: shown.length }, (_, at) => shown.slice(0, at) + shown.slice(at + 1)));
    for (const next of nexts) visit([...path, next]);
  };
  visit([]);
  return broken;
}

// "1.23.5" and "1.23,5" are "1.234.50" and "1.234,50" cut short: the same separators, a walk of about a second.
const AMOUNTS = ["0,75", "0,50", "300,00", "1.23.5", "1.23,5", "6.5.", "0.1.23"];

describe("single-character deletions out of a refused text never join its digits", () => {
  it.each([["MoneyField", MONEY], ["the forecast amount field", FORECAST], ["the add form's field", ADD]] as const)("%s", (_name, Field) => {
    expect(AMOUNTS.flatMap((text) => walk(Field, text, false))).toEqual([]);
  }, 60_000);

  it("PercentField", () => {
    expect(["0,75", "0,50", "6,5", "6.5.", "0.1.23", "11,20"].flatMap((text) => walk(PERCENT, text, true))).toEqual([]);
  }, 60_000);
});
