import { hasBadComma } from "@flow/shared";
import { useEffect, useRef, useState, type ChangeEvent, type ClipboardEvent } from "react";

/** FLOW-1453: what a field says for a comma that is not a thousands separator ("300,00"). */
export const AMOUNT_COMMA_ERROR = "כתבו נקודה עשרונית במקום פסיק.";

/** What a field says after its refused comma was taken out, until the next edit (FLOW-1453). */
export const AMOUNT_JOINED_ERROR = "הסכום לא נקלט. הוסיפו נקודה או הקלידו שוב.";
/** The same on a field that holds a percent. */
export const PERCENT_JOINED_ERROR = "לא נקלט. הוסיפו נקודה או הקלידו שוב.";

/** What a sheet's hold line says under a field that already says why (FLOW-1453). */
export const AMOUNT_NOT_SAVED = "השינוי לא נשמר.";

// The comma and the Arabic decimal mark: what hasBadComma refuses.
const MARKS = /[,\u066b]/g;
const NOT_AMOUNT = /[^\d.,\u066b]/g;

/** "1,", "1,50", "1,500,": more digits can still make it thousands, so nothing is said while it is typed. */
function canStillGroup(text: string): boolean {
  return /^-?[1-9]\d{0,2}(,\d{3})*,\d{0,2}$/.test(text);
}

/**
 * An amount field writes its own thousands commas, so they are dropped and written again on each edit. A comma the
 * person put in that is not a thousands separator must not be dropped with them (FLOW-1453): this returns the text to
 * keep as typed, and null when the field can format it as usual. `previous` is what the field held, `inserted` what
 * this edit added.
 */
export function heldAmount(previous: string, next: string, inserted: string): string | null {
  if (inserted.search(MARKS) < 0 && !hasBadComma(previous)) return null;
  const typed = next.replace(NOT_AMOUNT, "");
  return hasBadComma(typed) ? typed : null;
}

/**
 * Calls `left` once the person has moved on from the field: after a blur, Enter, or a tap elsewhere. It only brings a
 * message on screen, never a value: it waits for the step to end so the line it adds does not move a button out from
 * under the press that is on it.
 */
function whenLeft(input: HTMLInputElement, left: () => void): () => void {
  let down = false;
  let blurred = false;
  let timer: number | undefined;
  const later = () => {
    window.clearTimeout(timer);
    timer = window.setTimeout(left, 0);
  };
  const elsewhere = (target: EventTarget | null) =>
    !(target instanceof Node && (input.closest(".ui-field, .ui-fe-amount, .ui-forecast-page-amount") ?? input).contains(target));
  const pointerDown = () => { down = true; };
  // A mouse blurs on the press and clicks on the release: the blur waits for the release. A disabled button never
  // clicks, so its release is the step.
  const pointerUp = (event: Event) => {
    down = false;
    if (blurred || (event.target instanceof Element && event.target.closest(":disabled") != null)) later();
  };
  const click = (event: Event) => { if (elsewhere(event.target)) later(); };
  const blur = () => {
    blurred = true;
    if (!down) later();
  };
  const focus = () => { blurred = false; };
  const key = (event: KeyboardEvent) => { if (event.key === "Enter") later(); };
  const onWindow = [["pointerdown", pointerDown], ["pointerup", pointerUp], ["pointercancel", pointerUp], ["click", click]] as const;
  for (const [name, listener] of onWindow) window.addEventListener(name, listener, true);
  input.addEventListener("blur", blur);
  input.addEventListener("focus", focus);
  input.addEventListener("keydown", key);
  return () => {
    window.clearTimeout(timer);
    for (const [name, listener] of onWindow) window.removeEventListener(name, listener, true);
    input.removeEventListener("blur", blur);
    input.removeEventListener("focus", focus);
    input.removeEventListener("keydown", key);
  };
}

type AmountEntry = {
  /** What the parent holds. */
  value: string;
  onValueChange: (next: string) => void;
  /** The field's own formatting of what the input holds. Null for a field that keeps the text as it is. */
  format: ((next: string) => string) | null;
  keepMinus?: boolean;
};

/**
 * FLOW-1453: the comma rules of an amount input.
 * - A refused comma stays as typed. While the text can still become thousands ("1,50") nothing is said; the message
 *   comes once the person moves on. The parent holds the refused text, so nothing saves meanwhile.
 * - Taking a refused comma out would join the digits on both sides ("300,00" to 30,000). The input shows what is left,
 *   with the caret where it was, but the parent keeps the refused text and the field says the amount is not taken yet.
 *   Only another edit hands a value up: no blur, key, tap or timer does, so no save can store the joined digits.
 *   Undo and redo do not count as that edit, and taking out a stray comma that leaves the last accepted amount does.
 */
export function useAmountEntry({ value, onValueChange, format, keepMinus = false }: AmountEntry) {
  const pasted = useRef<string | null>(null);
  const element = useRef<HTMLInputElement | null>(null);
  /** The last value with no refused comma. */
  const accepted = useRef("");
  /** Joined digits that were never taken, each with the refused text they came from, so undo and redo cannot take them. */
  const untaken = useRef(new Map<string, string>());
  const [typing, setTyping] = useState<string | null>(null);
  const [joined, setJoined] = useState<{ from: string; text: string } | null>(null);
  const waiting = joined?.from === value ? joined.text : null;
  const bad = hasBadComma(value);
  if (!bad) accepted.current = value;
  const quiet = waiting == null && bad && typing === value;
  const message = waiting != null ? AMOUNT_JOINED_ERROR : bad && !quiet ? AMOUNT_COMMA_ERROR : null;

  useEffect(() => {
    const input = element.current;
    if (!quiet || input == null) return;
    return whenLeft(input, () => { setTyping(null); });
  }, [quiet, value]);

  return {
    /** The text to show instead of the parent's while a joined amount waits for another edit. */
    waiting,
    /** What to say under the field now; null for nothing. */
    message,
    /** A refused comma is still being typed: a screen says nothing about this field yet. */
    quiet,
    onPaste: (event: ClipboardEvent<HTMLInputElement>) => {
      pasted.current = event.clipboardData.getData("text");
      // Its own input event follows at once. A paste that changes nothing has none, so the text is not kept.
      window.setTimeout(() => { pasted.current = null; }, 0);
    },
    /** `shown` is what the input showed before this edit. */
    onChange: (event: ChangeEvent<HTMLInputElement>, shown: string) => {
      element.current = event.currentTarget;
      const next = event.target.value;
      const { inputType = "", data } = event.nativeEvent as Partial<InputEvent>;
      const paste = pasted.current;
      pasted.current = null;
      const marks = (text: string) => text.match(MARKS)?.length ?? 0;
      const composing = inputType === "insertCompositionText";
      // Undo and redo report no text: like a deletion, they may only take marks away.
      const history = inputType.startsWith("history");
      // A composing keyboard reports the whole word, the field's own commas included: its marks are counted instead.
      const deletion = inputType.startsWith("delete") || ((composing || history) && marks(next) < marks(shown));
      const inserted = deletion ? "" : composing ? (marks(next) > marks(shown) ? "," : "") : data ?? paste ?? next;
      const typed = paste == null && (inputType === "insertText" || composing || deletion);
      const minus = keepMinus && next.trim().startsWith("-") ? "-" : "";
      const held = format == null ? null : heldAmount(waiting ?? value, next, inserted);
      const left = `${minus}${next.replace(NOT_AMOUNT, "")}`;
      const before = (waiting ?? value).replace(/[^\d.,\u066b-]/g, "");
      // A comma went and digits on both sides of it are now one number. Nothing is joined when the text is cut off at
      // the comma, when only a leading comma goes, or when what is left is the amount that was accepted before.
      const joins = deletion && waiting == null && hasBadComma(value) && !hasBadComma(left) && marks(left) < marks(before)
        && !before.startsWith(left) && before.replace(/^[,\u066b]+/, "") !== left
        && (format == null ? next : format(next)) !== accepted.current;
      if (joins) untaken.current.set(left, value);
      // Undo or redo can also land on joined digits from a later, accepted text.
      const from = joins ? value : history ? untaken.current.get(left) : undefined;
      if (from != null) {
        setTyping(null);
        setJoined({ from, text: format == null ? next : left });
        if (from !== value) onValueChange(from);
        return;
      }
      const text = held != null ? `${minus}${held}` : format == null ? next : format(next);
      setJoined(null);
      setTyping(typed && message !== AMOUNT_COMMA_ERROR && hasBadComma(text) && canStillGroup(text) ? text : null);
      onValueChange(text);
    },
  };
}
