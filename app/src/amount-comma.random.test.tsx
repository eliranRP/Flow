// FLOW-1453: thousands of random edit sequences over an amount field, with a fixed seed. Whatever the person does, a
// refused text's digits are not taken while the field still says the same, and the screen and what is taken agree.
// The checks read the screen with their own parser, not the app's.
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { useState } from "react";
import { describe, expect, it } from "vitest";
import { emptyDraft } from "./add-entry";
import { AddEntryView } from "./screens/add-entry-view";
import { MoneyField } from "./ui/money-field";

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

const KEYS = ["0", "0", "0", "1", "3", "5", ",", ",", ".", "a", " ", "-"];
const PASTES = ["300,00", "30000", "30,000", "1,500", "1500", ",50", "1,23,456", "123456", "12,500", "500", "0.50", "1.234,50"];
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

/** The checks' own reading of an amount: cents, or null. Commas only as thousands, two decimals at most, no minus. */
function reading(text: string): bigint | null {
  const match = /^(\d+|[1-9]\d{0,2}(?:,\d{3})+)(?:\.(\d{1,2}))?$/.exec(text);
  if (match == null) return null;
  const [, whole = "", cents = ""] = match;
  return BigInt(whole.replaceAll(",", "")) * 100n + BigInt(cents.padEnd(2, "0"));
}

/** The checks' own word for a comma that is not a thousands one. */
function strayComma(text: string): boolean {
  return /[,\u066b]/.test(text) && !/^-?[1-9]\d{0,2}(,\d{3})*(\.\d*)?$/.test(text.replace(/[^\d.,\u066b-]/g, ""));
}

const digits = (text: string) => text.replace(/[^\d.]/g, "").replace(/\.+$/, "");
const SEQUENCES = 1500;
// The whole add form draws slower than one field.
const ADD_SEQUENCES = 600;
const STEPS = 14;

/** A typed leading zero makes the field write "0,010": its own comma, not a refused one. */
const ownZeros = (text: string) => /^-?0\d{0,2}(,\d{3})+(\.\d*)?$/.test(text);
const plainOf = (text: string) => (ownZeros(text) ? text.replace(/,/g, "") : text);
const refusedText = (text: string) => strayComma(plainOf(text));

function run(Field: typeof Money, formats: boolean, sequences: number, seed: number) {
  const random = randomFrom(seed);
  const broken: string[] = [];
  const counts = { steps: 0, refused: 0, waiting: 0, taken: 0 };
  for (let sequence = 0; sequence < sequences; sequence += 1) {
    const start = random.pick(["", "30000", "3000", "1500", "123456"]);
    render(<Field start={start} />);
    const input: HTMLInputElement = screen.getByRole("textbox", { name: "סכום" });
    const held = screen.getByTestId("held");
    const undo: string[] = [];
    const redo: string[] = [];
    const log = [`start ${JSON.stringify(input.value)}`];
    // What the checks remember, from the screen alone.
    let refusedNow: string | null = null;
    const everRefused = new Set<string>();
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
        if (figure.length < 3 || figure.includes(".")) continue;
        inputType = "insertFromPaste";
        data = `${figure.slice(0, -2)},${figure.slice(-2)}`;
        next = data;
      } else if (op === "paste" || op === "paste-all") {
        inputType = "insertFromPaste";
        data = random.pick(PASTES);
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
      const taken = reading(held.textContent);
      const said = input.getAttribute("aria-invalid") === "true";
      const retyped = data != null && data === next && (inputType === "insertFromPaste" || data.length === 1);
      const history = inputType.startsWith("history");
      const fail = (rule: string) => broken.push(`(${rule}) sequence ${String(sequence)}: ${log.join(" · ")}`);
      // (a) What is taken is the plain reading of the screen.
      if (taken != null && taken !== reading(plainOf(shown))) fail("a");
      // (b) A refused text's digits are not taken without a change to them or the whole text anew.
      if (taken != null && !retyped && (digits(shown) === refusedNow || (history && everRefused.has(digits(shown))))) fail("b");
      // (d) A text that waits is left as the edit made it: not reformatted, so the caret stays too.
      if (taken == null && said && !refusedText(shown) && digits(shown) === refusedNow && shown !== next) fail("d");
      // (c) A good-looking amount that is not taken says so.
      if (taken == null && reading(shown) != null && !said) fail("c");
      if (taken != null) {
        counts.taken += 1;
        if (!history) refusedNow = null;
      } else if (refusedText(shown)) {
        // Commas the person put in or left refused; a deletion that only breaks a good amount's grouping puts none in.
        // A field that writes its own commas can break a good amount's grouping by a deletion, which is no refusal.
        // The add form writes none, so there only a text cut to start with a comma is not one.
        const own = wasRefused || (data ?? "").includes(",") || history || (!formats && !/^-?[,\u066b]/.test(shown));
        if (own && digits(shown) !== "") {
          counts.refused += 1;
          refusedNow = digits(shown);
          everRefused.add(refusedNow);
        }
      } else if (reading(shown.replace(/[^\d.]/g, "")) != null && said) {
        counts.waiting += 1;
      }
      if (broken.length > 0) break;
    }
    cleanup();
    if (broken.length >= 3) break;
  }
  return { broken, counts };
}

describe("random edits of an amount field (seed 1453)", () => {
  it.each([["MoneyField", Money, true, SEQUENCES], ["the add form", AddForm, false, ADD_SEQUENCES]] as const)("%s keeps the rules", (name, Field, formats, sequences) => {
    const { broken, counts } = run(Field, formats, sequences, 1453);
    console.log(name, JSON.stringify({ sequences, ...counts }));
    expect(broken).toEqual([]);
  }, 240_000);
});
