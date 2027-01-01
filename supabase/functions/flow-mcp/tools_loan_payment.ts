// MCP tool: a loan's escrow, and so its monthly payment, from an effective date on (FLOW-1435, decision 0281). One
// write, set_loan_payment, through mcp_set_loan_payment with the idempotency key, the write rate limit and undo (kind
// loan_payment, id: the write's id). Principal and interest stay driven by the principal and the rate, so a payment
// given alone sets the escrow to the payment less the principal and interest of the first schedule row on or after
// the date.
import { z } from "zod";
import {
  DATE,
  decimalText,
  envelopeOf,
  fail,
  isCalendarDate,
  majorString,
  minorFromMajor,
  minorFromMajorNonNegative,
  named,
  type ToolResult,
  type ToolRpc,
  UUID,
  WRITE_REFUSED,
} from "./tools_args.ts";
import { loadLoans, loanKindOf, storedLoanSchedule } from "./tools_loans.ts";

const AMOUNT = z.union([z.number(), z.string()]);

const setLoanPaymentSchema = z.object({
  idempotency_key: z.string().min(1).max(128),
  loan_id: z.string().regex(UUID).transform((id) => id.toLowerCase()),
  effective_date: z.string().regex(DATE),
  payment: AMOUNT.optional(),
  // null removes the change on that date.
  escrow: AMOUNT.nullable().optional(),
  note: z.string().max(200).nullable().optional(),
}).strict();

/** The tool's argument allow-list, merged into ALLOWED in tools_schemas.ts (through tools_loan_writes.ts). */
export const LOAN_PAYMENT_ALLOWED: Record<string, Set<string>> = {
  set_loan_payment: new Set(["idempotency_key", "loan_id", "effective_date", "payment", "escrow", "note"]),
};

export const LOAN_PAYMENT_WRITES = ["set_loan_payment"] as const;
export const LOAN_PAYMENT_UNDO_KINDS = ["loan_payment"] as const;

const LOAN_PAYMENT_PROPERTIES: Record<string, unknown> = {
  idempotency_key: { type: "string" },
  loan_id: { type: "string" },
  effective_date: { type: "string" },
  payment: { type: ["number", "string"] },
  escrow: { type: ["number", "string", "null"] },
  note: { type: ["string", "null"] },
};

export const LOAN_PAYMENT_WRITE_SPECS = [
  {
    name: "set_loan_payment",
    description: "Change a loan's monthly payment from effective_date (YYYY-MM-DD) on, for example after the servicer's escrow analysis (FLOW-1435): schedule rows due on or after that date take the new escrow, and rows before it keep theirs (update_loan's escrow and payment change every row). Principal and interest stay driven by the principal and the rate (set_loan_rate), so the payment is principal and interest plus escrow. Give escrow (the new escrow, in major units), payment (the new total, in major units; a comma only separates thousands, so 300,00 is refused: use a decimal point; the escrow is then the payment less the principal and interest of the first schedule row on or after the date), or both (they must agree with that row's principal and interest, else validation naming it; conflict when a rate or terms write moved that row since it was read: read the loan and try again). escrow null (and no payment) removes the change on that date (payment change not found when there is none). note (up to 200 characters) is kept with it, for example the servicer's letter. A date before the loan's start is refused (payment change before the loan start), and so is a demand loan (a demand loan has no escrow). Payments already attached keep their parts; attach_loan_payment, get_loan_schedule, list_loans (escrow_changes, and payment_minor and escrow_minor as of today) and the forecasts use the escrow in force. Returns id (the write), change_id, previous_escrow_minor (null when there was no change on that date), payment_minor and principal_interest_minor (the first row on or after the date; null when none is due then or the change was removed) and undo_kind. The loan and date are the ones sent; escrow_minor comes back when it was not sent as escrow (worked out from payment), has more than two decimals (rounded), or was written with spaces between its thousands, and note only when what is kept differs from what was sent (spaces trimmed, a blank note null): with neither, the escrow is kept as sent (none when removed) and so is the note (none when not sent); undo is kind loan_payment with that id and puts the change back as it was, a conflict once it changed since or while a later set_loan_payment write on that loan and date is not undone (undo that first). A loan takes at most 120 changes (too many payment changes).",
    inputSchema: {
      type: "object",
      properties: LOAN_PAYMENT_PROPERTIES,
      required: ["idempotency_key", "loan_id", "effective_date"],
      additionalProperties: false,
    },
    annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: true },
  },
];

// Digits and thousands commas, and at most two significant decimals. The parser has already refused a misplaced comma,
// so what is left to tell apart is rounding and spaces between the thousands.
const PLAIN_AMOUNT = /^\+?[\d,]+(\.\d{1,2}0*)?$/;

/** Whether the stored amount is what the text as sent says. */
function storedAsWritten(amount: number | string, stored: unknown): boolean {
  const minor = minorFromMajorNonNegative(amount, "escrow");
  return PLAIN_AMOUNT.test(decimalText(amount).trim()) && typeof minor === "bigint" && Number(minor) === stored;
}

/**
 * FLOW-1452: the answer leaves out what only repeats the arguments. escrow_minor stays when the tool worked
 * it out from payment, rounded the amount given or may have read it otherwise than meant, and note when what
 * is kept differs from what was sent.
 */
function withoutEchoes(
  data: Record<string, unknown>,
  escrow: number | string | null | undefined,
  note: string | null | undefined,
): Record<string, unknown> {
  const { loan_id: _loan, effective_date: _date, escrow_minor, note: kept, ...rest } = data;
  const echoed = escrow === null || (escrow !== undefined && storedAsWritten(escrow, escrow_minor));
  return {
    ...rest,
    ...(echoed ? {} : { escrow_minor }),
    ...(kept === (note ?? null) ? {} : { note: kept }),
  };
}

type Row = { dueDate: string; interestMinor: bigint; principalMinor: bigint };

export async function loanPaymentWrite(args: Record<string, unknown>, rpc: ToolRpc): Promise<ToolResult> {
  const parsed = setLoanPaymentSchema.safeParse(args);
  if (!parsed.success || !isCalendarDate(parsed.data.effective_date)) return fail("validation", "validation");
  const { payment, escrow, effective_date: effectiveDate } = parsed.data;
  const note = parsed.data.note == null || parsed.data.note.trim() === "" ? null : parsed.data.note.trim();
  if (payment === undefined && escrow === undefined) return fail("validation", "payment or escrow is required");
  const removing = payment === undefined && escrow === null;
  if (removing && note != null) return fail("validation", "note: only with a payment or an escrow");
  if (payment !== undefined && escrow === null) return fail("validation", "escrow null removes a change: leave out payment");

  let paymentMinor: bigint | null = null;
  if (payment !== undefined) {
    const minor = named(minorFromMajor(payment, "payment"), "payment", "expected an amount above zero");
    if (typeof minor !== "bigint") return minor;
    paymentMinor = minor;
  }
  let escrowMinor: bigint | null = null;
  if (escrow != null) {
    const minor = named(minorFromMajorNonNegative(escrow, "escrow"), "escrow", "expected an amount of zero or more");
    if (typeof minor !== "bigint") return minor;
    escrowMinor = minor;
  }

  // The first schedule row on or after the date: its principal and interest set or check the payment.
  let row: Row | null = null;
  if (!removing) {
    const loans = await loadLoans(rpc);
    if (!Array.isArray(loans)) return loans;
    const loan = loans.find((candidate) => candidate.id === parsed.data.loan_id);
    if (loan == null) return fail("refused", "loan not found");
    if (loanKindOf(loan) === "demand") return fail("refused", "a demand loan has no escrow");
    const schedule = storedLoanSchedule(loan);
    if ("rows" in schedule) row = schedule.rows.find((candidate) => candidate.dueDate >= effectiveDate) ?? null;
    else if (paymentMinor != null && escrowMinor == null) return schedule;
    // With escrow given too and no row to check it against, the escrow stands.
    if (paymentMinor != null && row == null && escrowMinor == null) {
      return fail("validation", `payment: no schedule row is due on or after ${effectiveDate}; give escrow`);
    }
    if (paymentMinor != null && row != null) {
      const pi = row.interestMinor + row.principalMinor;
      if (escrowMinor == null) {
        if (paymentMinor < pi) {
          return fail("validation", `payment: below the principal and interest of ${majorString(pi)} due ${row.dueDate}`);
        }
        escrowMinor = paymentMinor - pi;
      } else if (paymentMinor - escrowMinor !== pi) {
        return fail(
          "validation",
          `payment less escrow is ${majorString(paymentMinor - escrowMinor)}, the principal and interest due ${row.dueDate} is ${majorString(pi)}`,
        );
      }
    }
  }

  // FLOW-876: a payment derived or checked here stands on the principal and interest read above. The database checks
  // it against the stored schedule under the loan's lock (conflict when a rate or terms write moved it since).
  const checkedPi = paymentMinor != null && row != null ? row.interestMinor + row.principalMinor : null;
  const result = await rpc("mcp_set_loan_payment", {
    p_idempotency_key: parsed.data.idempotency_key,
    p_loan_id: parsed.data.loan_id,
    p_effective_date: effectiveDate,
    p_escrow_minor: escrowMinor == null ? null : Number(escrowMinor),
    p_note: note,
    ...(checkedPi == null ? {} : { p_principal_interest_minor: Number(checkedPi) }),
  });
  if (result.status >= 400) return fail("refused", WRITE_REFUSED);
  const body = result.json as { ok?: unknown; data?: Record<string, unknown> } | null;
  if (body?.ok === true && body.data != null && typeof body.data === "object") {
    const pi = row == null || escrowMinor == null ? null : row.interestMinor + row.principalMinor;
    return envelopeOf({
      ...body,
      data: {
        ...withoutEchoes(body.data, escrow, parsed.data.note),
        payment_minor: pi == null || escrowMinor == null ? null : Number(pi + escrowMinor),
        principal_interest_minor: pi == null ? null : Number(pi),
      },
    });
  }
  return envelopeOf(result.json);
}
