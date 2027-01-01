import { hasBadComma } from "@flow/shared";
import { useEffect, useRef, useState, type ChangeEvent, type ClipboardEvent } from "react";

/** FLOW-1453: what a field says for a comma that is not a thousands separator ("300,00"). */
export const AMOUNT_COMMA_ERROR = "כתבו נקודה עשרונית במקום פסיק.";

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
 * Runs `settle` once the person has moved on from the field: after a blur, Enter, or a tap elsewhere. It runs after
 * that step is over, so a save in the same step still sees the field as it was.
 */
function whenLeft(input: HTMLInputElement, settle: () => void): () => void {
  let down = false;
  let blurred = false;
  let timer: number | undefined;
  const later = () => {
    window.clearTimeout(timer);
    timer = window.setTimeout(settle, 0);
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
 * - Taking a refused comma out would join the digits on both sides ("300,00" to 30,000). The text and the caret stay
 *   as they are, and the parent keeps the refused text, until the next edit or until the person moves on. Only then is
 *   the amount formatted and handed up, so a save in that same step does not store it.
 */
export function useAmountEntry({ value, onValueChange, format, keepMinus = false }: AmountEntry) {
  const pasted = useRef<string | null>(null);
  const element = useRef<HTMLInputElement | null>(null);
  const [typing, setTyping] = useState<string | null>(null);
  const [joined, setJoined] = useState<{ from: string; text: string; message: boolean } | null>(null);
  const pending = joined?.from === value ? joined : null;
  const bad = hasBadComma(value);
  const quiet = bad && typing === value;
  const message = pending ? pending.message : bad && !quiet;
  const unsettled = pending != null || quiet;
  const latest = useRef({ pending, onValueChange, format });
  latest.current = { pending, onValueChange, format };

  useEffect(() => {
    const input = element.current;
    if (!unsettled || input == null) return;
    return whenLeft(input, () => {
      const now = latest.current;
      setTyping(null);
      setJoined(null);
      if (now.pending != null && now.format != null) now.onValueChange(now.format(now.pending.text));
    });
  }, [unsettled, value, pending?.text]);

  return {
    /** The text to show instead of the parent's while a joined amount waits. */
    waiting: pending?.text ?? null,
    /** Whether to show AMOUNT_COMMA_ERROR now. */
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
      const deletion = inputType.startsWith("delete");
      // A composing keyboard reports the whole word, the field's own commas included: only an added one counts.
      const inserted = deletion
        ? ""
        : inputType === "insertCompositionText"
          ? (next.match(MARKS)?.length ?? 0) > (shown.match(MARKS)?.length ?? 0) ? "," : ""
          : data ?? paste ?? next;
      const typed = paste == null && (inputType === "insertText" || inputType === "insertCompositionText" || deletion);
      const hand = (text: string) => {
        setJoined(null);
        setTyping(typed && !message && canStillGroup(text) ? text : null);
        onValueChange(text);
      };
      if (format == null) {
        hand(next);
        return;
      }
      const previous = pending?.text ?? value;
      const minus = keepMinus && next.trim().startsWith("-") ? "-" : "";
      const held = heldAmount(previous, next, inserted);
      if (held != null) {
        hand(`${minus}${held}`);
        return;
      }
      const left = `${minus}${next.replace(NOT_AMOUNT, "")}`;
      if (deletion && hasBadComma(previous) && left !== "" && left !== previous.replace(/,+$/, "")) {
        setTyping(null);
        setJoined({ from: value, text: left, message });
        return;
      }
      setTyping(null);
      setJoined(null);
      onValueChange(format(next));
    },
  };
}
