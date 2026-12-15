import { z } from "zod";
import { agorotSchema } from "./dashboard.ts";

/**
 * Jev missing bills and expected months (decision 0131). Both are SQL reads; the app only
 * draws them. Amounts are minor units in the party's currency, expenses negative.
 */

const currencySchema = z.string().regex(/^[A-Z]{3}$/);
const daySchema = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);

/** FLOW-415 (decision 0175): how often a recurring party comes. */
const paceSchema = z.enum(["month", "2months", "quarter", "year"]);
export type RecurringPace = z.infer<typeof paceSchema>;

/** One recurring supplier whose bill for this month has not come in (`missing_bills`). */
const missingBillSchema = z.object({
  /** null on an income row (decision 0175): the party is a customer. */
  supplier_id: z.string().nullable(),
  supplier_name: z.string().nullable().transform((name) => name ?? ""),
  /** FLOW-415 (decision 0175): the party, a supplier or a customer. */
  direction: z.enum(["expense", "income"]).optional(),
  party_id: z.string().optional(),
  party_name: z.string().nullable().optional(),
  currency: currencySchema,
  typical_amount_minor: agorotSchema,
  typical_day: z.number().int(),
  expected_by: daySchema,
  months_seen: z.number().int().nonnegative(),
  last_doc_date: daySchema.nullable().optional(),
  project_id: z.string().nullable().optional(),
  category_id: z.string().nullable().optional(),
  /** FLOW-415 (decision 0172): the last bill's net, and the names of where it files. */
  last_amount_minor: agorotSchema.nullable().optional(),
  project_name: z.string().nullable().optional(),
  category_name: z.string().nullable().optional(),
  /** `auto` found by the rule, `user` marked recurring by the owner. */
  source: z.enum(["auto", "user"]).optional(),
  /** FLOW-415 (decision 0175): how often it comes, and the month it is late for (YYYY-MM). */
  pace: paceSchema.optional(),
  pace_source: z.enum(["auto", "user"]).optional(),
  due_month: z.string().regex(/^\d{4}-\d{2}$/).optional(),
  /** The key `dismiss_recurring_alert('missing', …)` takes. */
  alert_key: z.string().optional(),
  /**
   * FLOW-430 (decision 0179): a party that may be this one under another name, for the user to
   * answer with `answer_recurring_match`; null when there is none. The app reads no `transaction_id`.
   */
  suggestion: z
    .object({
      party_id: z.string(),
      party_name: z.string().nullable().optional(),
      doc_date: daySchema,
      amount_minor: agorotSchema,
    })
    .nullable()
    .optional(),
});

/** `missing_bills` returns a JSON array, ordered by the typical day. */
export const missingBillsSchema = z.array(missingBillSchema).nullable().transform((rows) => rows ?? []);

/**
 * FLOW-415 (decision 0172): a recurring supplier seen this month whose lines so far differ from the
 * usual amount by 20% or more, either way (`recurring_changes`). Largest change first.
 */
const recurringChangeSchema = z.object({
  supplier_id: z.string().nullable(),
  supplier_name: z.string().nullable().transform((name) => name ?? ""),
  direction: z.enum(["expense", "income"]).optional(),
  party_id: z.string().optional(),
  party_name: z.string().nullable().optional(),
  /** `recurring_this_month` (decision 0175): true at 20% or more either way. */
  changed: z.boolean().optional(),
  pace: paceSchema.optional(),
  /** The key `dismiss_recurring_alert('change', …)` takes: the payment's id. */
  alert_key: z.string().optional(),
  currency: currencySchema,
  amount_minor: agorotSchema,
  typical_amount_minor: agorotSchema,
  /** Signed whole percent: 38 is up 38%. */
  change_percent: z.number().int(),
  typical_day: z.number().int().nullable().optional(),
  transaction_id: z.string(),
  project_id: z.string().nullable().optional(),
  project_name: z.string().nullable().optional(),
  category_id: z.string().nullable().optional(),
  category_name: z.string().nullable().optional(),
  source: z.enum(["auto", "user"]).optional(),
  /** FLOW-913: how many of this month's lines `amount_minor` sums (several rents from one party). */
  line_count: z.number().int().optional(),
});

export const recurringChangesSchema = z.array(recurringChangeSchema).nullable().transform((rows) => rows ?? []);

/**
 * FLOW-1437 (decision 0283): `recurring_amount_changes` (FLOW-1436, decision 0282): this month's recurring payments off
 * their usual amount by more than 1% or 5 units, less what the user dismissed. A loan payment names its loan, its parts
 * against the previous payment, and the part that explains the difference. Largest difference first.
 */
const amountChangePartSchema = z.object({
  part: z.string(),
  amount_minor: agorotSchema,
  previous_minor: agorotSchema.nullable(),
  scheduled_minor: agorotSchema.nullable(),
});

const recurringAmountChangeSchema = z.object({
  direction: z.enum(["expense", "income"]),
  party_id: z.string(),
  party_name: z.string(),
  currency: currencySchema,
  project_id: z.string().nullable(),
  project_name: z.string().nullable(),
  /** The month's latest line: the key `dismiss_recurring_alert('change', …)` takes, and the line `set_payment_amount` writes through. */
  transaction_id: z.string(),
  doc_date: z.string(),
  /** Signed: expenses negative. */
  amount_minor: agorotSchema,
  typical_amount_minor: agorotSchema,
  /** Signed: positive is more than usual. */
  difference_minor: agorotSchema,
  change_percent: z.number().int(),
  /** Unsigned: this month's amount. */
  suggested_usual_minor: agorotSchema,
  loan_id: z.string().nullable(),
  loan_name: z.string().nullable(),
  changed_part: z.string().nullable(),
  components: z.array(amountChangePartSchema).nullable().transform((parts) => parts ?? []),
});

export const recurringAmountChangesSchema = z.array(recurringAmountChangeSchema).nullable().transform((rows) => rows ?? []);
export type RecurringAmountChange = z.output<typeof recurringAmountChangeSchema>;

/**
 * FLOW-415 (decision 0175): every recurring supplier and customer seen this month, changed or not
 * (`recurring_this_month`), for הגיעו החודש. The same rows as `recurring_changes`, not filtered by
 * dismissals. Expenses first, then by name.
 */
export const recurringThisMonthSchema = recurringChangesSchema;

/**
 * FLOW-415: one payment's recurring switch (`payment_recurring`, and `set_payment_recurring` with
 * `prior_override` for the undo). A null party (no supplier or customer) cannot be marked.
 */
export const paymentRecurringSchema = z.object({
  transaction_id: z.string(),
  party: z
    .object({
      direction: z.enum(["income", "expense"]),
      id: z.string(),
      name: z.string().nullable().transform((name) => name ?? ""),
      currency: currencySchema,
    })
    .nullable(),
  recurring: z.boolean(),
  /** true or false: the owner's switch; null: the rule decides. */
  override: z.boolean().nullable(),
  detected: z.boolean(),
  typical_day: z.number().int().nullable(),
  typical_amount_minor: agorotSchema.nullable(),
  prior_override: z.boolean().nullable().optional(),
  /** FLOW-415 (decision 0175): how often it comes, the owner's or the detected one. */
  pace: paceSchema.nullable().optional(),
  /** The owner's pace; null: the detected one decides. */
  pace_override: paceSchema.nullable().optional(),
  detected_pace: paceSchema.nullable().optional(),
  /** yyyy-mm, the month the next payment is due. */
  next_due_month: z.string().nullable().optional(),
  /** set_payment_pace's pace before the change, for ביטול. */
  prior_pace: paceSchema.nullable().optional(),
  /** Decision 0189: owner when the usual amount is the owner's, computed otherwise; null when not recurring. */
  typical_amount_source: z.enum(["owner", "computed"]).nullable().optional(),
  /** The owner's usual amount on the line's charge, positive; null when none. */
  owner_amount_minor: agorotSchema.nullable().optional(),
});

const expectedCurrencySchema = z.object({
  currency: currencySchema,
  income_minor: agorotSchema,
  expense_minor: agorotSchema,
});

/** One recurring party behind the expected figures. */
const expectedPartySchema = z.object({
  direction: z.enum(["income", "expense"]),
  party_id: z.string(),
  name: z.string().nullable().transform((name) => name ?? ""),
  currency: currencySchema,
  typical_amount_minor: agorotSchema,
  typical_day: z.number().int(),
  /** FLOW-1205: only in an answer with months (flow-mcp's); the app asks with none and reads no count. */
  months_seen: z.number().int().nonnegative().optional(),
  seen_this_month: z.boolean(),
  project_id: z.string().nullable().optional(),
  category_id: z.string().nullable().optional(),
  /** How often it comes (decision 0175); omitted on older payloads. */
  pace: paceSchema.nullable().optional(),
  /** yyyy-mm, the month the next payment is due. */
  next_due_month: z.string().nullable().optional(),
  /** FLOW-1266: the owner's end date, yyyy-mm-dd; omitted when none. */
  ends_on: z.string().nullable().optional(),
  /** True when the charge pays a loan (its lines have loan parts): its amount is the whole payment, principal included. */
  pays_loan: z.boolean().optional(),
  /**
   * FLOW-1037 (decision 0255): this month's payment of the charge seems to have come under another party (a loan
   * moved to a new servicer), until the owner answers with `answer_recurring_handover`; null when not. The month
   * forecast leaves such a charge out. Omitted on older payloads.
   */
  handover: z
    .object({
      party_id: z.string(),
      party_name: z.string().nullable(),
      transaction_id: z.string(),
      doc_date: daySchema,
      amount_minor: agorotSchema,
    })
    .nullable()
    .optional(),
});

/** `expected_months(months, project_id)`: this month (still to come) and the next ones; today and recurring[] only with months 0. */
export const expectedMonthsSchema = z.object({
  today: daySchema,
  project_id: z.string().nullable().optional(),
  months: z
    .array(
      z.object({
        month: z.string().regex(/^\d{4}-\d{2}$/),
        open: z.boolean(),
        by_currency: z.array(expectedCurrencySchema).nullable().transform((rows) => rows ?? []),
      }),
    )
    // FLOW-1193: p_months 0 answers without months[].
    .nullish()
    .transform((rows) => rows ?? []),
  recurring: z.array(expectedPartySchema).nullable().transform((rows) => rows ?? []),
});

export type MissingBill = z.infer<typeof missingBillSchema>;
export type RecurringChange = z.infer<typeof recurringChangeSchema>;
export type PaymentRecurring = z.infer<typeof paymentRecurringSchema>;
export type ExpectedParty = z.infer<typeof expectedPartySchema>;
export type ExpectedMonths = z.infer<typeof expectedMonthsSchema>;
