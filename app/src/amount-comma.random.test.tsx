// FLOW-1453: thousands of random edit sequences over an amount or a percent field, with a fixed seed. Whatever the
// person does, a refused text's digits are not taken while the field still says the same, and the screen and what is
// taken agree. A second point is never taken (FLOW-1455), and a percent takes no comma (FLOW-1454). The checks read
// the screen with their own parser, not the app's.
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { useState } from "react";
import { describe, expect, it } from "vitest";
import { emptyDraft } from "./add-entry";
import { AddEntryView } from "./screens/add-entry-view";
import { MoneyField, PercentField } from "./ui/money-field";

/** A small seeded generator (mulberry32), so a failure repeats. */
function randomFrom(seed: number) {
  let state = seed;
  const next = () => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const below = (n: number) => Math.floor(next() * n);
  return { below, pick: <T,>(items: readonly T[]) => items[below(items.length)] as T };
}

const KEYS = ["0", "0", "0", "1", "3", "5", ",", ",", ".", ".", "a", " ", "-"];
const PASTES = ["0,75", "0,50", "0.1.23", "300,00", "30000", "30,000", "1,500", "1500", ",50", "1,23,456", "123456", "12,500", "500", "0.50", "1.234,50", "1.234.50", "1..5", "30.0.00", "300.00.", "1,500.00 ש.ח", "500 ש.ח."];
const PERCENT_PASTES = ["0,75", "0.1.23", "6,5", "6.5", "65", "33,33", "6,875", "11.2042", "6.5.5", "1.2.3", ",5", "6..5", "100", "6.875", "6.5."];
const OPS = ["key", "key", "key", "backspace", "backspace", "delete", "replace", "comma-out", "comma-out", "letter", "paste", "paste-all", "correct", "correct", "undo", "redo"] as const;

function Money({ start }: { start: string }) {
  const [value, setValue] = useState(start);
  return (
    <>
      <MoneyField label="סכום" value={value} onValueChange={setValue} />
      <output data-testid="held">{value}</output>
    </>
  );
}

function Percent({ start, places }: { start: string; places: number }) {
  const [value, setValue] = useState(start);
  return (
    <>
      <PercentField label="סכום" value={value} decimals={places} onValueChange={setValue} />
      <output data-testid="held">{value}</output>
    </>
  );
}

/** The add form itself: its amount keeps the text as it is. */
function AddForm({ start }: { start: string }) {
  const [draft, setDraft] = useState({ ...emptyDraft(null, "01/01/2027"), amount: start });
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

type Kind = {
  Field: (props: { start: string }) => React.ReactElement;
  starts: string[];
  pastes: string[];
  /** Whether the field writes its own thousands commas. */
  formats: boolean;
  /** A percent takes no comma at all. */
  percent: boolean;
  /** The decimals the field keeps; null for one that keeps the text as it is. */
  keeps: number | null;
};

/** The checks' own reading of a figure in ten thousandths, or null. One point, no minus; an amount's commas only as thousands. */
function reading(text: string, percent: boolean): bigint | null {
  const match = (percent ? /^(\d+)(?:\.(\d{1,4}))?$/ : /^(\d+|[1-9]\d{0,2}(?:,\d{3})+)(?:\.(\d{1,2}))?$/).exec(text);
  if (match == null) return null;
  const [, whole = "", fraction = ""] = match;
  return BigInt(whole.replaceAll(",", "")) * 10_000n + BigInt(fraction.padEnd(4, "0"));
}

/** The checks' own word for a comma that is not a thousands one. */
function strayComma(text: string, percent: boolean): boolean {
  if (percent) return /[,\u066b]/.test(text);
  const figure = text.replace(/[^\d.,\u066b-]/g, "");
  const onePoint = figure.replace(/\./g, (point, at: number) => (at === figure.indexOf(".") ? point : ""));
  return /[,\u066b]/.test(text) && !/^-?[1-9]\d{0,2}(,\d{3})*(\.\d*)?$/.test(onePoint);
}

/** A leading zero says nothing, so it is not part of what a text says. */
const digits = (text: string) => text.replace(/[^\d.]/g, "").replace(/\.+$/, "").replace(/^0+(?=\d)/, "");
const points = (text: string) => text.split(".").length - 1;
const SEQUENCES = 1500;
// The whole add form draws slower than one field.
const ADD_SEQUENCES = 600;
const PERCENT_SEQUENCES = 1500;
const STEPS = 14;

/** A typed leading zero makes the field write "0,010": its own comma, not a refused one. */
const ownZeros = (text: string) => /^-?0\d{0,2}(,\d{3})+(\.\d*)?$/.test(text);
const plainOf = (text: string) => (ownZeros(text) ? text.replace(/,/g, "") : text);
function run({ Field, starts, pastes, formats, percent, keeps }: Kind, sequences: number, seed: number) {
  const refusedText = (text: string) => strayComma(plainOf(text), percent);
  const random = randomFrom(seed);
  const broken: string[] = [];
  const counts = { steps: 0, refused: 0, waiting: 0, taken: 0, twoPoints: 0, cutHeld: 0 };
  for (let sequence = 0; sequence < sequences; sequence += 1) {
    const start = random.pick(starts);
    render(<Field start={start} />);
    const input: HTMLInputElement = screen.getByRole("textbox", { name: "סכום" });
    const held = screen.getByTestId("held");
    const undo: string[] = [];
    const redo: string[] = [];
    const log = [`start ${JSON.stringify(input.value)}`];
    // What the checks remember, from the screen alone.
    let refusedNow: string | null = null;
    const everRefused = new Set<string>();
    // Every refused digits since an amount was last taken.
    const blocked = new Set<string>();
    for (let step = 0; step < STEPS; step += 1) {
      const before = input.value;
      const wasRefused = refusedText(before);
      const op = random.pick(OPS);
      const at = random.below(before.length + 1);
      const to = at + random.below(before.length - at + 1);
      const splice = (from: number, until: number, text: string) => before.slice(0, from) + text + before.slice(until);
      const comma = before.indexOf(",", random.below(before.length + 1));
      let next: string;
      let inputType = "insertText";
      let data: string | null = null;
      if (op === "key" || op === "letter") {
        data = op === "letter" ? random.pick(["a", " ", "/", "ץ"]) : random.pick(KEYS);
        next = splice(at, at, data);
      } else if (op === "replace") {
        data = random.pick(KEYS);
        next = splice(at, Math.max(to, Math.min(at + 1, before.length)), data);
      } else if (op === "backspace" || op === "delete") {
        inputType = op === "backspace" ? "deleteContentBackward" : "deleteContentForward";
        next = to > at ? splice(at, to, "") : op === "backspace" ? splice(Math.max(at - 1, 0), at, "") : splice(at, at + 1, "");
      } else if (op === "comma-out") {
        if (comma < 0) continue;
        inputType = "deleteContentBackward";
        next = splice(comma, comma + 1, "");
      } else if (op === "correct") {
        // The owner's case: an amount stored 100 times too large, pasted again as it should have been, with a comma.
        const figure = digits(before);
        if (figure.length < (percent ? 2 : 3) || figure.includes(".")) continue;
        inputType = "insertFromPaste";
        data = percent ? `${figure.slice(0, -1)},${figure.slice(-1)}` : `${figure.slice(0, -2)},${figure.slice(-2)}`;
        next = data;
      } else if (op === "paste" || op === "paste-all") {
        inputType = "insertFromPaste";
        data = random.pick(pastes);
        next = op === "paste-all" ? data : splice(at, to, data);
      } else {
        const from = op === "undo" ? undo : redo;
        const text = from.pop();
        if (text === undefined) continue;
        (op === "undo" ? redo : undo).push(before);
        inputType = op === "undo" ? "historyUndo" : "historyRedo";
        next = text;
      }
      if (next === before) continue;
      if (op !== "undo" && op !== "redo") {
        undo.push(before);
        redo.length = 0;
      }
      fireEvent.input(input, { target: { value: next }, inputType, data });
      counts.steps += 1;
      log.push(`${op} → ${JSON.stringify(next)} shows ${JSON.stringify(input.value)} holds ${JSON.stringify(held.textContent)}`);

      const shown = input.value;
      const taken = reading(held.textContent, percent);
      const said = input.getAttribute("aria-invalid") === "true";
      // The whole text anew, or one character typed into an emptied field.
      const retyped = data != null && data === next && (inputType === "insertFromPaste" || data.length === 1);
      if (before === "" && next.length === 1 && inputType === "insertText") blocked.clear();
      const history = inputType.startsWith("history");
      const fail = (rule: string) => broken.push(`(${rule}) sequence ${String(sequence)}: ${log.join(" · ")}`);
      // (a) What is taken is the plain reading of the screen.
      if (taken != null && taken !== reading(plainOf(shown), percent)) fail("a");
      // (g) A second point or a percent's comma put in is never dropped so that the rest is taken.
      // A pasted currency word's own points are no decimal points.
      const typedPoints = points(inputType === "insertFromPaste" ? next.replace(/\p{L}\D*$/u, (tail) => tail.replaceAll(".", "")) : next);
      if (taken != null && (typedPoints > 1 || (percent && /[,\u066b]/.test(next)))) fail("g");
      // (e) A second point is never taken.
      if (points(shown) > 1) {
        counts.twoPoints += 1;
        if (taken != null) fail("e");
        if (!said) fail("c2");
      }
      // (f) Out of a refused or waiting text, decimals the field would have to cut are not cut and taken.
      const decimals = /^[^.]*\.(\d*?)0*$/.exec(next.replace(/[^\d.]/g, ""))?.[1]?.length ?? 0;
      if (keeps != null && (wasRefused || points(before) > 1) && !retyped && points(next) === 1 && decimals > keeps) {
        counts.cutHeld += 1;
        if (taken != null) fail("f");
      }
      // (b) A refused text's digits are not taken without a change to them or the whole text anew.
      if (taken != null && !retyped && (blocked.has(digits(shown)) || (history && everRefused.has(digits(shown))))) fail("b");
      // (d) A text that waits is left as the edit made it: not reformatted, so the caret stays too.
      if (taken == null && said && !refusedText(shown) && points(shown) < 2 && digits(shown) === refusedNow && shown !== next) fail("d");
      // (c) A good-looking amount that is not taken says so.
      if (taken == null && reading(shown, percent) != null && !said) fail("c");
      if (taken != null) {
        counts.taken += 1;
        if (!history) {
          refusedNow = null;
          blocked.clear();
        }
      } else if (refusedText(shown)) {
        // Commas the person put in or left refused; a deletion that only breaks a good amount's grouping puts none in.
        // A field that writes its own commas can break a good amount's grouping by a deletion, which is no refusal.
        // The add form writes none, so there only a text cut to start with a comma is not one.
        const own = percent || wasRefused || (data ?? "").includes(",") || history || (!formats && !/^-?[,\u066b]/.test(shown));
        if (own && digits(shown) !== "") {
          counts.refused += 1;
          refusedNow = digits(shown);
          everRefused.add(refusedNow);
          blocked.add(refusedNow);
        }
      } else if (reading(shown.replace(/[^\d.]/g, ""), percent) != null && said) {
        counts.waiting += 1;
      }
      // Both separators out of a refused text join its digits too, so those are remembered as well.
      const cut = said && keeps != null && (/^[^.]*\.(\d*?)0*$/.exec(shown.replace(/[^\d.]/g, ""))?.[1]?.length ?? 0) > keeps;
      const joinable = taken == null && (refusedText(shown) || points(shown) > 1 || cut) && digits(shown).includes(".");
      if (joinable) blocked.add(shown.replace(/\D/g, "").replace(/^0+(?=\d)/, ""));
      if (broken.length > 0) break;
    }
    cleanup();
    if (broken.length >= 3) break;
  }
  return { broken, counts };
}

const AMOUNTS = ["", "30000", "3000", "1500", "123456", "300.50"];
const MONEY: Kind = { Field: Money, starts: AMOUNTS, pastes: PASTES, formats: true, percent: false, keeps: 2 };
const ADD: Kind = { Field: AddForm, starts: AMOUNTS, pastes: PASTES, formats: false, percent: false, keeps: 2 };
const percentKind = (places: number): Kind => ({
  Field: ({ start }) => <Percent start={start} places={places} />,
  starts: ["", "65", "6.5", "100", places > 2 ? "11.2042" : "33.3"],
  pastes: PERCENT_PASTES, formats: false, percent: true, keeps: places,
});

describe("random edits of an amount or percent field (seed 1453)", () => {
  it.each([
    ["MoneyField", MONEY, SEQUENCES], ["the add form", ADD, ADD_SEQUENCES],
    ["PercentField at four decimals", percentKind(4), PERCENT_SEQUENCES], ["PercentField at two decimals", percentKind(2), PERCENT_SEQUENCES],
  ] as const)("%s keeps the rules", (name, kind, sequences) => {
    const { broken, counts } = run(kind, sequences, 1453);
    console.log(name, JSON.stringify({ sequences, ...counts }));
    expect(broken).toEqual([]);
  }, 240_000);
});
