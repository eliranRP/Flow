import { parseDecimalHalfEven, ungroupAmount, type LoanScheduleRow } from "@flow/shared";
import { useEffect, useState } from "react";
import { Button } from "../ui/button";
import { formatDisplay } from "../ui/date-math";
import { ListRow } from "../ui/list-row";
import { MoneyField } from "../ui/money-field";
import { Sheet } from "../ui/sheet";
import { LoanDateField } from "./loan-close-sheet";
import { escrowChangeLine } from "./loan-copy";
import { escrowInForce, type LoanDetail, type LoanEscrowRow } from "./loan-detail-data";
import type { SheetSave } from "./loan-detail-sheets";
import type { LoanEscrowWrite } from "./loan-detail-store";
import { LOAN_CURRENCY_MARK, formatLoanMoney, minorToInput } from "./loan-form";

type From = "today" | "date";

/** The escrow field: cents, 0 or more. Null when it is not an amount. */
export function escrowMinorOfInput(text: string): bigint | null {
  const trimmed = ungroupAmount(text);
  if (trimmed === null || trimmed === "" || trimmed.startsWith("-")) return null;
  try {
    return parseDecimalHalfEven(trimmed, 2);
  } catch {
    return null;
  }
}

/** The payment due on the first schedule row on or after `day` with `escrowMinor`: its principal and interest stay. */
export function paymentWithEscrow(rows: readonly LoanScheduleRow[] | null, day: string, escrowMinor: bigint): bigint | null {
  const row = rows?.find((item) => item.dueDate >= day);
  return row == null ? null : row.interestMinor + row.principalMinor + escrowMinor;
}

/**
 * FLOW-1435 מסים וביטוח / שינוי מסים וביטוח: the escrow, and so the monthly payment, from a day on (an escrow
 * analysis letter). "מתי השינוי חל?" first, as the rate sheet asks it, then the new amount; the line under it says the
 * payment it makes. An existing change opens on its own day and adds "הסרת השינוי".
 */
export function LoanEscrowSheet({
  loan,
  change,
  open,
  today,
  paymentDates,
  nextDue,
  scheduleRows,
  onOpenChange,
  onSave,
  onRemove,
  returnFocusRef,
}: {
  loan: Pick<LoanDetail, "name" | "startDate" | "currency" | "escrowMinor" | "escrowChanges">;
  /** The change being edited; null adds one. */
  change: LoanEscrowRow | null;
  open: boolean;
  today: string;
  /** The attached payments' dates: the line counts those on or after the day. */
  paymentDates: readonly string[];
  /** The next scheduled payment. */
  nextDue: string | null;
  /** The loan's schedule, for the payment the new escrow makes. */
  scheduleRows: readonly LoanScheduleRow[] | null;
  onOpenChange: (open: boolean) => void;
  onSave: SheetSave<LoanEscrowWrite>;
  onRemove: SheetSave<LoanEscrowRow>;
  returnFocusRef?: { current: HTMLElement | null };
}) {
  const start = loan.startDate;
  const firstDay = today < start ? start : today;
  const startValue = change ? minorToInput(change.escrowMinor) : "";
  const [from, setFrom] = useState<From>(change == null ? "today" : "date");
  const [date, setDate] = useState(change?.effectiveDate ?? firstDay);
  const [amount, setAmount] = useState(startValue);
  const [busy, setBusy] = useState<"save" | "remove" | null>(null);
  const [error, setError] = useState<{ field: "date" | "form"; text: string } | null>(null);
  const [checked, setChecked] = useState(false);
  useEffect(() => {
    if (!open) return;
    setFrom(change == null ? "today" : "date");
    setDate(change?.effectiveDate ?? firstDay);
    setAmount(change ? minorToInput(change.escrowMinor) : "");
    setError(null);
    setChecked(false);
  }, [open, change, firstDay]);
  const day = from === "today" ? firstDay : date;
  const minor = escrowMinorOfInput(amount);
  const dateBefore = day < start;
  const amountError = checked && minor == null ? (amount.trim() === "" ? "חסר סכום." : "הסכום הוא 0 או יותר.") : undefined;
  const dateError = dateBefore ? `התאריך לפני תחילת ההלוואה (${formatDisplay(start)}).` : error?.field === "date" ? error.text : undefined;
  const since = paymentDates.filter((paid) => paid >= day).length;
  const before = escrowInForce(loan, day).escrowMinor;
  const payment = minor == null ? null : paymentWithEscrow(scheduleRows, day, minor);
  async function save() {
    setChecked(true);
    if (busy != null || minor == null || dateBefore) return;
    setBusy("save");
    setError(null);
    const failed = await onSave({ ...(change ? { id: change.id, note: change.note } : {}), effectiveDate: day, escrowMinor: minor });
    setBusy(null);
    if (failed == null) onOpenChange(false);
    else if (failed !== "") setError({ field: failed.includes("תחילת ההלוואה") ? "date" : "form", text: failed });
  }
  return (
    <Sheet
      open={open}
      onOpenChange={(next) => {
        if (!next && busy != null) return false;
        onOpenChange(next);
      }}
      title={change ? "שינוי מסים וביטוח" : "מסים וביטוח"}
      hint={loan.name}
      returnFocusRef={returnFocusRef}
    >
      <form
        className="ui-stack"
        onSubmit={(event) => {
          event.preventDefault();
          void save();
        }}
      >
        <p className="ui-loan-sheet-head" id="loan-escrow-from">מתי השינוי חל?</p>
        <div role="radiogroup" aria-labelledby="loan-escrow-from">
          <ListRow control="radio"
            layout="picker"
            title="מהיום"
            description={<><bdi className="ui-num" dir="ltr">{formatDisplay(firstDay)}</bdi> והלאה</>}
            selected={from === "today"}
            disabled={busy != null}
            onSelect={() => { setFrom("today"); setError(null); }}
          />
          <ListRow control="radio"
            layout="picker"
            title="מתאריך…"
            description="גם תאריך שעבר"
            selected={from === "date"}
            disabled={busy != null}
            onSelect={() => { setFrom("date"); setError(null); }}
          />
        </div>
        {from === "date" ? (
          <LoanDateField
            label="מתאריך"
            value={date}
            min={start}
            allowFuture
            disabled={busy != null}
            error={dateError}
            onChange={(iso) => {
              setDate(iso);
              setError(null);
            }}
          />
        ) : null}
        <p className="ui-loan-sheet-line">{escrowChangeLine(day, today, since, nextDue)}</p>
        <MoneyField
          label="מסים וביטוח בחודש"
          value={amount}
          prefix={LOAN_CURRENCY_MARK[loan.currency]}
          reserveMessage
          enterKeyHint="done"
          disabled={busy != null}
          placeholder={minorToInput(before)}
          hint={payment == null ? undefined : `התשלום החודשי ${formatLoanMoney(payment, loan.currency)}`}
          error={amountError}
          onValueChange={(next) => {
            setAmount(next);
            setError(null);
          }}
        />
        {error?.field === "form" ? <p className="ui-field-message ui-loan-sheet-error" role="alert">{error.text}</p> : null}
        <Button type="submit" full busy={busy === "save"} disabled={busy === "remove"}>שמירת הסכום</Button>
        {change ? (
          <div className="ui-loan-sheet-quiet">
            <Button
              variant="link"
              quiet
              busy={busy === "remove"}
              disabled={busy === "save"}
              onClick={() => {
                if (busy != null) return;
                setBusy("remove");
                setError(null);
                void onRemove(change).then((failed) => {
                  setBusy(null);
                  if (failed == null) onOpenChange(false);
                  else if (failed !== "") setError({ field: "form", text: failed });
                });
              }}
              className="ui-btn-link-bad"
            >
              הסרת השינוי
            </Button>
          </div>
        ) : null}
      </form>
    </Sheet>
  );
}
