import { useId, type KeyboardEventHandler, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { AMOUNT_CUT_ERROR, AMOUNT_JOINED_ERROR, PERCENT_CUT_ERROR, PERCENT_JOINED_ERROR, useAmountEntry } from "./amount-input";
import { flowControlName } from "./field-name";
import { holdFieldMouse, holdFieldPointer } from "./field-pointer";

type MoneyFieldProps = {
  label: string;
  /** The row already names the part. The label stays for the input (FLOW-325). */
  hideLabel?: boolean;
  value: string;
  onValueChange: (raw: string) => void;
  error?: string;
  /** The id of a message outside the field that describes it, such as a row's message (FLOW-325). */
  describedBy?: string;
  id?: string;
  disabled?: boolean;
  /** Defaults to ₪. A dollar loan passes $. */
  prefix?: string;
  /** A leading minus stays, so the form can show an error instead of dropping it. */
  keepMinus?: boolean;
  /** The figure is a percent, so what the field says does not call it a sum (FLOW-1453). */
  percent?: boolean;
  /** Where the message is drawn, for a field in a box of fixed height (the line split). Default: under the field. */
  messageSlot?: HTMLElement | null;
  /** Keeps the message line when there is no error, so the form does not jump. */
  reserveMessage?: boolean;
  enterKeyHint?: "next" | "done";
  onBlur?: () => void;
  onFocus?: () => void;
  onKeyDown?: KeyboardEventHandler<HTMLInputElement>;
  /** Drawn inside the field after the input (the loan form's $ / ₪ switch). Default: nothing. */
  trailing?: ReactNode;
  /** Under the field, in the message line, while there is no error (FLOW-139d). */
  hint?: ReactNode;
  /** Shown in an empty field (the composer's "0", board LedgerComposer; the loan's principal, FLOW-472). */
  placeholder?: string;
};

function describedByIds(...ids: Array<string | undefined>): string | undefined {
  const list = ids.filter((id): id is string => id != null && id !== "");
  return list.length > 0 ? list.join(" ") : undefined;
}

function digitsOnly(raw: string, keepMinus: boolean): string {
  const negative = keepMinus && raw.trim().startsWith("-");
  const cleaned = raw.replace(/[^\d.]/g, "");
  const [whole, frac, more] = cleaned.split(".");
  // A second point is refused, never cut at (FLOW-1455): the text stays whole.
  const body = more != null ? cleaned : frac == null ? (whole ?? "") : `${whole ?? ""}.${frac.slice(0, 2)}`;
  if (!negative) return body;
  return body === "" ? "-" : `-${body}`;
}

function grouped(raw: string): string {
  if (raw === "" || raw === "-") return raw;
  const negative = raw.startsWith("-");
  const body = negative ? raw.slice(1) : raw;
  const [whole, frac] = body.split(".");
  const withCommas = (whole ?? "").replace(/\B(?=(\d{3})+(?!\d))/g, ",");
  const shown = frac == null ? withCommas : `${withCommas}.${frac}`;
  return negative ? `-${shown}` : shown;
}

/**
 * The stored value is digits. Grouping is display-only, so a blur cannot
 * hand the parent a comma that the agorot parser rejects. The one exception is a comma the
 * person put in that is not a thousands separator (FLOW-1453, useAmountEntry), or a second
 * decimal point (FLOW-1455): the value keeps the text as typed and the parent's parser refuses it.
 */
export function MoneyField({
  label,
  hideLabel = false,
  value,
  onValueChange,
  error,
  describedBy,
  id,
  disabled = false,
  prefix = "₪",
  keepMinus = false,
  percent = false,
  messageSlot,
  reserveMessage = false,
  enterKeyHint = "next",
  onBlur,
  onFocus,
  onKeyDown,
  trailing,
  hint,
  placeholder,
}: MoneyFieldProps) {
  const generated = useId();
  const fieldId = flowControlName("flow-amount", generated, id);
  const errorId = `${fieldId}-error`;
  const entry = useAmountEntry({ value, onValueChange, format: (next) => digitsOnly(next, keepMinus), keepMinus });
  const shown = entry.waiting ?? (entry.refused ? value : grouped(value));
  // While a refused comma is still being typed the field says nothing, the form's own line included.
  const said = !percent ? entry.message
    : entry.message === AMOUNT_JOINED_ERROR ? PERCENT_JOINED_ERROR
    : entry.message === AMOUNT_CUT_ERROR ? PERCENT_CUT_ERROR : entry.message;
  const message = said ?? (entry.quiet ? undefined : error);
  const line = message || reserveMessage || hint ? (
    // The comma message comes as the text is typed, so it is a new element that announces itself.
    <span
      key={entry.message ?? "message"}
      id={errorId}
      role={entry.message != null ? "alert" : undefined}
      className={message ? "ui-field-message" : hint ? "ui-field-hint" : "ui-field-message ui-field-message-slot"}
    >
      {message ?? hint ?? ""}
    </span>
  ) : null;
  return (
    <div className={message ? "ui-field ui-field-error" : "ui-field"}>
      <label className={hideLabel ? "sr-only" : "ui-field-label"} htmlFor={fieldId}>
        {label}
      </label>
      <div
        className="ui-money-field ui-field-control"
        data-vaul-no-drag=""
        onPointerDown={holdFieldPointer}
        onMouseDown={holdFieldMouse}
      >
        {/* The prefix sits beside a hidden copy of the digits, so its gap stays the same whatever
            the commas and dot measure (FLOW-310). An empty field mirrors its placeholder, so the
            prefix sits beside that instead of over it (FLOW-472). */}
        <span className="ui-money-lead" aria-hidden="true">
          <span className="ui-money-prefix">{prefix}</span>
          <span className="ui-money-mirror">{shown === "" ? (placeholder ?? "") : shown}</span>
        </span>
        <input
          id={fieldId}
          name={fieldId}
          dir="ltr"
          inputMode="decimal"
          autoComplete="off"
          autoCorrect="off"
          autoCapitalize="none"
          spellCheck={false}
          type="text"
          value={shown}
          disabled={disabled}
          placeholder={placeholder}
          enterKeyHint={enterKeyHint}
          aria-invalid={message ? true : undefined}
          aria-describedby={describedByIds(message ? errorId : undefined, describedBy)}
          onPointerDown={holdFieldPointer}
          onFocus={onFocus}
          onBlur={onBlur}
          onKeyDown={onKeyDown}
          data-bad-amount={entry.refused ? "" : undefined}
          onPaste={entry.onPaste}
          onChange={(event) => { entry.onChange(event, shown); }}
        />
        {trailing}
      </div>
      {messageSlot === undefined ? line : messageSlot == null ? null : createPortal(line, messageSlot)}
    </div>
  );
}

type PercentFieldProps = {
  label: string;
  value: string;
  onValueChange: (raw: string) => void;
  /** The row already names the project. The label stays for the input. */
  hideLabel?: boolean;
  /** Stable id. Callers pass split-pct-{projectId} so the field is not a contact. */
  id?: string;
  name?: string;
  error?: string;
  /** The id of a message outside the field that describes it, such as a row's message (FLOW-325). */
  describedBy?: string;
  disabled?: boolean;
  /** The last row in a split uses "done". */
  enterKeyHint?: "next" | "done";
  /** Split shares keep one decimal. A loan rate can keep four, so 11.2042 stays. */
  decimals?: number;
  /** A leading minus stays, so the form can show an error instead of dropping it. */
  keepMinus?: boolean;
  /** Keeps the message line when there is no error, so the form does not jump. */
  reserveMessage?: boolean;
  /** Where the field's own refusal is drawn, for a field in a box of fixed height (the line split). */
  messageSlot?: HTMLElement | null;
  onBlur?: () => void;
};

/** "33.3" stays "33.3" at one decimal. Extra digits are dropped. */
function percentDigits(raw: string, places: number, keepMinus: boolean): string {
  const negative = keepMinus && raw.trim().startsWith("-");
  const cleaned = raw.replace(/[^\d.]/g, "");
  const [whole, frac, more] = cleaned.split(".");
  const body = more != null ? cleaned : frac == null ? (whole ?? "") : `${whole ?? ""}.${frac.slice(0, places)}`;
  if (!negative) return body;
  return body === "" ? "-" : `-${body}`;
}

/**
 * A percent share. The suffix sits in the padding, so 100 never shares the digit box. A comma or a second decimal
 * point stays as typed and is refused (FLOW-1454, FLOW-1455, useAmountEntry), so the parent's parser saves nothing.
 */
export function PercentField({
  label,
  value,
  onValueChange,
  hideLabel = false,
  id,
  name,
  error,
  describedBy,
  disabled = false,
  enterKeyHint = "next",
  decimals = 1,
  keepMinus = false,
  reserveMessage = false,
  messageSlot,
  onBlur,
}: PercentFieldProps) {
  const generated = useId();
  const fieldId = id ?? flowControlName("split-pct", generated);
  const fieldName = name ?? fieldId;
  const errorId = `${fieldId}-error`;
  const entry = useAmountEntry({ value, onValueChange, format: (next) => percentDigits(next, decimals, keepMinus), keepMinus, percent: true });
  const shown = entry.waiting ?? value;
  const message = entry.message ?? error;
  const line = message || reserveMessage ? (
    <span
      key={entry.message ?? "message"}
      id={errorId}
      role={entry.message != null ? "alert" : undefined}
      className={reserveMessage ? "ui-field-message ui-field-message-slot" : "ui-field-message"}
    >
      {message ?? ""}
    </span>
  ) : null;
  return (
    <div className={message ? "ui-field ui-field-error ui-percent-field" : "ui-field ui-percent-field"}>
      <label className={hideLabel ? "sr-only" : "ui-field-label"} htmlFor={fieldId}>
        {label}
      </label>
      <div
        className="ui-money-field ui-field-control ui-percent-control"
        data-vaul-no-drag=""
        onPointerDown={holdFieldPointer}
        onMouseDown={holdFieldMouse}
      >
        <span className="ui-percent-suffix" aria-hidden="true">
          %
        </span>
        <input
          id={fieldId}
          name={fieldName}
          dir="ltr"
          inputMode="decimal"
          autoComplete="off"
          autoCorrect="off"
          autoCapitalize="none"
          spellCheck={false}
          enterKeyHint={enterKeyHint}
          disabled={disabled}
          type="text"
          value={shown}
          aria-invalid={message ? true : undefined}
          aria-describedby={describedByIds(message ? errorId : undefined, describedBy)}
          onPointerDown={holdFieldPointer}
          onFocus={(event) => {
            event.currentTarget.select();
          }}
          onBlur={onBlur}
          onPaste={entry.onPaste}
          onChange={(event) => { entry.onChange(event, shown); }}
        />
      </div>
      {messageSlot === undefined || entry.message == null ? line : messageSlot == null ? null : createPortal(line, messageSlot)}
    </div>
  );
}
