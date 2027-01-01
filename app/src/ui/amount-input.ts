import { hasBadComma } from "@flow/shared";
import { useRef, type ChangeEvent, type ClipboardEvent } from "react";

/** FLOW-1453: what a field says for a comma that is not a thousands separator ("300,00"). */
export const AMOUNT_COMMA_ERROR = "כתבו נקודה עשרונית במקום פסיק.";

/**
 * What the person's own edit put into the field: nothing for a deletion, the typed or pasted text otherwise, and the
 * whole value when the browser does not say (autofill).
 */
export function useInsertedText() {
  const pasted = useRef<string | null>(null);
  return {
    onPaste: (event: ClipboardEvent<HTMLInputElement>) => {
      pasted.current = event.clipboardData.getData("text");
    },
    insertedText: (event: ChangeEvent<HTMLInputElement>): string => {
      const { inputType, data } = event.nativeEvent as Partial<InputEvent>;
      const paste = pasted.current;
      pasted.current = null;
      if (inputType?.startsWith("delete")) return "";
      return data ?? paste ?? event.target.value;
    },
  };
}

/**
 * An amount field writes its own thousands commas, so they are dropped and written again on each edit. A comma the
 * person put in that is not a thousands separator must not be dropped with them (FLOW-1453): this returns the text to
 * keep as typed, and null when the field can format it as usual. `previous` is what the field held, `inserted` what
 * this edit added.
 */
export function heldAmount(previous: string, next: string, inserted: string): string | null {
  if (!inserted.includes(",") && !hasBadComma(previous)) return null;
  const typed = next.replace(/[^\d.,]/g, "");
  return hasBadComma(typed) ? typed : null;
}
