import { hasBadComma, ungroupAmount } from "@flow/shared";
import { useEffect, useRef, useState, type ChangeEvent, type ClipboardEvent } from "react";

/** FLOW-1453: what a field says for a comma that is not a thousands separator ("300,00"). */
export const AMOUNT_COMMA_ERROR = "כתבו נקודה עשרונית במקום פסיק.";

/** What a field says after its refused comma was taken out, until the next edit (FLOW-1453). */
export const AMOUNT_JOINED_ERROR = "הסכום לא נקלט. הוסיפו נקודה או הקלידו שוב.";
/** The same on a field that holds a percent. */
export const PERCENT_JOINED_ERROR = "לא נקלט. הוסיפו נקודה או הקלידו שוב.";

/** What a field says for a second decimal point ("1.234.50"), which used to be cut (FLOW-1455). */
export const AMOUNT_POINTS_ERROR = "השאירו נקודה עשרונית אחת.";

/** What a text that waits says when it already holds a point, so it is not told to add one. */
export const AMOUNT_CUT_ERROR = "הסכום לא נקלט. הקלידו שוב.";
/** The same on a field that holds a percent. */
export const PERCENT_CUT_ERROR = "לא נקלט. הקלידו שוב.";

/** What a sheet's hold line says under a field that already says why (FLOW-1453). */
export const AMOUNT_NOT_SAVED = "השינוי לא נשמר.";

// The comma and the Arabic decimal mark: what hasBadComma refuses.
const MARKS = /[,\u066b]/g;
const NOT_AMOUNT = /[^\d.,\u066b]/g;

/**
 * A pasted text without the points of a currency word after its last digit ("1,500.00 ש.ח"): they are no decimal
 * points. Only a paste is read this way, so a letter typed by a second point takes nothing back.
 */
const dropTailPoints = (text: string) => text.replace(/\p{L}\D*$/u, (tail) => tail.replaceAll(".", ""));

const secondPoint = (text: string) => text.indexOf(".") !== text.lastIndexOf(".");

/** The text with its first point only, so a second one does not make the field's own commas look wrong. */
const onePoint = (text: string) => text.replace(/\./g, (point, at: number) => (at === text.indexOf(".") ? point : ""));

/** A comma the field does not take: in a percent every one, since a percent has no thousands (FLOW-1454). */
const badMark = (text: string, percent: boolean) => (percent ? text.search(MARKS) >= 0 : hasBadComma(onePoint(text)));

/** Why an amount's or a percent's text is not taken, in the field's own words; null when it is not refused. */
export function amountRefusal(text: string, percent = false): string | null {
  if (badMark(text, percent)) return AMOUNT_COMMA_ERROR;
  return secondPoint(text) ? AMOUNT_POINTS_ERROR : null;
}

/** A text's number: its digits and point, without the zeros that add nothing. */
function figure(text: string): string {
  const [whole = "", cents = ""] = text.replace(/[^\d.]/g, "").split(".");
  return `${whole.replace(/^0+/, "")}.${cents.replace(/0+$/, "")}`;
}

/** What a text says once its commas and anything else that is no digit or point are gone. A last point adds nothing. */
function signature(text: string): string {
  return text.replace(/[^\d.]/g, "").replace(/\.+$/, "").replace(/^0+(?=\d)/, "");
}

/** "1,", "1,50", "1,500,": more digits can still make it thousands, so nothing is said while it is typed. */
function canStillGroup(text: string): boolean {
  return /^-?[1-9]\d{0,2}(,\d{3})*,\d{0,2}$/.test(text);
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
  /** A percent: no comma is a thousands separator, and the field writes none (FLOW-1454). */
  percent?: boolean;
  /**
   * What the field may hold after a point is taken out of a refused text, when `format` cuts no decimals (the forecast
   * item page): decimals it would cut are not taken.
   */
  keeps?: ((next: string) => string) | null;
  /** For an input whose text carries a sign and a currency mark: the amount's own text in it. */
  unwrap?: (text: string) => string;
};

/**
 * FLOW-1453: the comma rules of an amount input.
 * - A refused comma stays as typed, and the parent holds the refused text, so nothing saves meanwhile. While the text
 *   can still become thousands ("1,50") nothing is said; the message comes once the person moves on.
 * - One rule keeps digits from being joined ("300,00" to 30,000): a refused text is remembered by its digits and points,
 *   and while the field still says the same, it is not taken, however it got there. The input shows the text as it is,
 *   caret and all, and the field says so. A different digit or point is judged on its own; so is the whole text
 *   replaced by a paste, or typed into an emptied field. Undo and redo never take a refused one. A new value from the
 *   parent starts afresh.
 * - A second decimal point is refused the same way and the text kept (FLOW-1455). Taking a point out is judged on its
 *   own, unless it was the last separator left ("1.234.50" to "123450") or the field would then have to cut decimals:
 *   those wait too.
 */
export function useAmountEntry({ value, onValueChange, format, keepMinus = false, percent = false, keeps = format, unwrap = (text) => text }: AmountEntry) {
  const pasted = useRef<string | null>(null);
  const element = useRef<HTMLInputElement | null>(null);
  /** Each signature refused since the value was loaded, with the refused text the parent holds for it. */
  const refused = useRef(new Map<string, string>());
  /** The signatures not taken now: every one refused, until a different amount is taken. */
  const blocked = useRef(new Set<string>());
  const handed = useRef<string | null>(null);
  const seen = useRef<string | null>(null);
  if (value !== seen.current) {
    // Not from this field: the value was loaded or reset. A refused text it arrives with is refused here too.
    if (value !== handed.current) {
      refused.current = new Map(badMark(value, percent) ? [[signature(value), value]] : []);
      blocked.current = new Set(refused.current.keys());
    }
    seen.current = value;
  }
  const [typing, setTyping] = useState<string | null>(null);
  const [kept, setKept] = useState<{ from: string; text: string } | null>(null);
  const waiting = kept?.from === value ? kept.text : null;
  const bad = badMark(value, percent);
  const refusal = amountRefusal(value, percent);
  const quiet = waiting == null && bad && typing === value;
  // A text that waits with a point in it is not told to add one: adding it would make a second.
  const joined = waiting != null && waiting.includes(".")
    ? (percent ? PERCENT_CUT_ERROR : AMOUNT_CUT_ERROR)
    : (percent ? PERCENT_JOINED_ERROR : AMOUNT_JOINED_ERROR);
  const message = waiting != null ? joined : quiet ? null : refusal;

  useEffect(() => {
    const input = element.current;
    if (!quiet || input == null) return;
    return whenLeft(input, () => { setTyping(null); });
  }, [quiet, value]);

  return {
    /** The text to show instead of the parent's while it is not taken. */
    waiting,
    /** What to say under the field now; null for nothing. */
    message,
    /** The parent's text is refused, so it is shown as it is. */
    refused: refusal != null,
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
      const next = unwrap(event.target.value);
      const { inputType = "", data } = event.nativeEvent as Partial<InputEvent>;
      const paste = pasted.current;
      pasted.current = null;
      const marks = (text: string) => text.match(MARKS)?.length ?? 0;
      const deletion = inputType.startsWith("delete");
      const composing = inputType === "insertCompositionText";
      // A composing keyboard reports the whole word, the field's own commas included: its marks are counted instead.
      const inserted = deletion ? "" : composing ? (marks(next) > marks(shown) ? "," : "") : data ?? paste ?? next;
      // A formatted field writes its own commas. They are the person's once one is put in, or while a refused text shows.
      // A text that waits reads as a good amount, so its commas count as the field's again.
      const theirs = percent || (bad && waiting == null) || marks(inserted) > 0;
      const minus = keepMinus && next.trim().startsWith("-") ? "-" : "";
      // A field that formats drops the letters, so a pasted currency word's points go with them.
      const pastedText = unwrap(paste ?? (inputType.startsWith("insertFrom") ? data ?? "" : ""));
      const own = format != null && /\d/.test(pastedText) && next.endsWith(pastedText)
        ? `${next.slice(0, -pastedText.length)}${dropTailPoints(pastedText)}` : next;
      const clean = format == null ? next : `${minus}${own.replace(NOT_AMOUNT, "")}`;
      // The signature is of what the field would take: its formatting can drop a third decimal or a leading zero.
      const digits = signature(format == null ? next : format(own));
      const hand = (text: string, keep: string | null = null) => {
        setKept(keep == null ? null : { from: text, text: keep });
        const typed = paste == null && (deletion || composing || inputType === "insertText");
        setTyping(keep == null && typed && !percent && message !== AMOUNT_COMMA_ERROR && hasBadComma(text) && canStillGroup(text) ? text : null);
        handed.current = text;
        if (keep == null || text !== value) onValueChange(text);
      };
      const block = (said: string, text: string) => {
        blocked.current.add(said);
        refused.current.set(said, text);
      };
      // Every separator taken out of a refused text joins its digits too: "1.234.50" and "1.234,50" are not 123,450.
      // They are kept as the field would take them, which can drop a leading zero.
      const blockJoined = (text: string, held = text) => {
        const run = text.replace(/\D/g, "");
        if (signature(text).includes(".")) block(signature(format == null ? run : format(run)), held);
      };
      if (badMark(clean, percent) && (theirs || format == null)) {
        // A field that keeps the text writes no comma, so each one left in it is the person's. Only a text that now
        // starts with one, cut from the front of a good amount, joins nothing.
        if ((theirs || (format == null && !/^-?[,\u066b]/.test(clean))) && digits !== "") {
          block(digits, clean);
          blockJoined(clean);
        }
        hand(clean);
        return;
      }
      if (secondPoint(clean)) {
        blockJoined(clean);
        // A comma still bad here is the field's own, its grouping broken by this edit: it goes.
        hand(badMark(clean, percent) ? clean.replace(MARKS, "") : clean);
        return;
      }
      // One character typed into an emptied field starts over: nothing is left for it to join (a composing keyboard too).
      if (shown === "" && next.length === 1 && (inputType === "insertText" || composing)) blocked.current.clear();
      // The whole text pasted or keyed anew is the person's own retype; a keyboard's rewrite of it is not.
      const retyped = (inputType === "insertText" && data?.length === 1 && data === next)
        || ((inputType === "insertFromPaste" || inputType === "insertFromDrop") && (paste ?? data) === next);
      const history = inputType.startsWith("history");
      const held = !retyped && (blocked.current.has(digits) || history) ? refused.current.get(digits) : undefined;
      if (held != null) {
        blocked.current.add(digits);
        blockJoined(own, held);
        hand(held, next);
        return;
      }
      const taken = format == null ? next : format(own);
      // A point out of a refused text must not end in decimals cut off: "1.23450" is not 1.23.
      if (!retyped && refusal != null && keeps != null && figure(own) !== figure(keeps(own))) {
        // It is not taken, so taking its point out later joins digits too.
        blockJoined(own, value);
        hand(value, next);
        return;
      }
      // Only a different amount forgets it: an emptied field, a text that reads as no amount or one the field would have
      // to cut ("150.500" in the add form) does not.
      const amount = ungroupAmount(taken) ?? "";
      if (!history && /^\d+(\.\d+)?$/.test(amount) && (keeps == null || keeps(amount).replaceAll(",", "") === amount)) blocked.current.clear();
      hand(taken);
    },
  };
}
