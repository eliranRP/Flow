import { formatAmountText, type RecurringAmountChange } from "@flow/shared";
import { useQuery } from "@tanstack/react-query";
import { loadReadSchemas } from "./load-read-schemas";
import { useHomePreview, type HomePreview } from "./preview";
import { readyClient } from "./ready-client";
import type { RpcClient } from "./recurring-actions";
import { runUsualAmount } from "./usual-amount";
import { assertNoError } from "./use-write";

/**
 * FLOW-1437 (decision 0283): the recurring payments this month whose amount moved off the usual one
 * (`recurring_amount_changes`, FLOW-1436: more than 1% or 5 units), and what the owner answers each with: עדכון
 * מהחודש (the usual amount from this month), חד-פעמי or התעלמות (the alert set aside, as the 20% change's X).
 */

export const AMOUNT_CHANGES_KEY = "recurring-amount-changes";

export function amountChangesQueryOptions(preview: HomePreview) {
  return {
    queryKey: [AMOUNT_CHANGES_KEY, preview],
    // No signal: Home and the list share the read (FLOW-1352).
    queryFn: async (): Promise<RecurringAmountChange[]> => {
      const supabase = await readyClient();
      const { data, error } = await supabase.rpc("recurring_amount_changes", {});
      if (error) throw error;
      return (await loadReadSchemas()).recurringAmountChangesSchema.parse(data);
    },
  };
}

export function useAmountChangesQuery(active = true) {
  const preview = useHomePreview();
  return useQuery({ ...amountChangesQueryOptions(preview), enabled: active && preview === "off" });
}

/** The Hebrew name of a loan payment's part, as the loan page's split names it. */
const PART_NAMES: Record<string, string> = { interest: "ריבית", principal: "קרן", escrow: "מסים וביטוח", fees: "עמלות" };

function abs(minor: bigint): bigint {
  return minor < 0n ? -minor : minor;
}

export type AmountChangeView = {
  /** The payment's id: the row's key and the alert's. */
  id: string;
  /** "Harbor Servicing · Elm House". */
  title: string;
  /** "₪2,235.77" and "₪1,988.07", unsigned. */
  now: string;
  usual: string;
  /** "+₪247.70" or "−₪12.00". */
  difference: string;
  up: boolean;
  /** A loan payment's part that explains the difference: "ההפרש נראה כמו מסים וביטוח"; else null. */
  explained: string | null;
  /** What עדכון מהחודש writes: the loan's escrow from the month's 1st, or the charge's usual amount. */
  update: AmountUpdate;
};

export type AmountUpdate =
  | { kind: "escrow"; loanId: string; effectiveDate: string; escrowMinor: bigint }
  | { kind: "usual"; lineId: string; projectId: string | null; minor: number };

/** The month's 1st of a YYYY-MM-DD date. */
function monthStart(date: string): string {
  return `${date.slice(0, 7)}-01`;
}

/**
 * What עדכון מהחודש writes. A loan payment whose escrow explains the difference dates the new escrow on the loan from
 * the month's 1st (FLOW-1435), and the loan's charge then expects the schedule's payment (FLOW-1439); any other
 * charge takes this month's amount as its usual one (`set_payment_amount`, decision 0189).
 */
export function amountUpdate(row: RecurringAmountChange): AmountUpdate {
  const escrow = row.components.find((part) => part.part === "escrow");
  if (row.loan_id != null && row.changed_part === "escrow" && escrow != null) {
    return { kind: "escrow", loanId: row.loan_id, effectiveDate: monthStart(row.doc_date), escrowMinor: abs(escrow.amount_minor) };
  }
  return { kind: "usual", lineId: row.transaction_id, projectId: row.project_id, minor: Number(row.suggested_usual_minor) };
}

export function amountChangeView(row: RecurringAmountChange): AmountChangeView {
  const up = row.difference_minor > 0n;
  const part = row.changed_part == null ? null : PART_NAMES[row.changed_part] ?? null;
  return {
    id: row.transaction_id,
    title: [row.party_name, row.project_name].filter((name) => name != null && name !== "").join(" · "),
    now: formatAmountText(abs(row.amount_minor), row.currency),
    usual: formatAmountText(abs(row.typical_amount_minor), row.currency),
    difference: `${up ? "+" : "−"}${formatAmountText(abs(row.difference_minor), row.currency)}`,
    up,
    explained: row.loan_id != null && part != null ? `ההפרש נראה כמו ${part}` : null,
    update: amountUpdate(row),
  };
}

/** The changes Home's 20% row does not already show (the same payment, a bigger move). */
export function beyondBigChanges(rows: readonly RecurringAmountChange[], big: readonly { transaction_id: string }[]): RecurringAmountChange[] {
  const shown = new Set(big.map((row) => row.transaction_id));
  return rows.filter((row) => !shown.has(row.transaction_id));
}

/**
 * The write's undo: the escrow change it added (deleted on ביטול), or the one it replaced on the same date (written
 * back), or the owner's amount before.
 */
export type AmountUndo =
  | { kind: "escrow"; loanId: string; changeId: string; before: { effectiveDate: string; escrowMinor: number; note: string | null } | null }
  | { kind: "usual"; lineId: string; projectId: string | null; before: number | null };

/** What answer_loan_escrow_change returns (FLOW-1447): the change's id, and the change it replaced on the date. */
type EscrowAnswer = {
  change_id: string;
  before: { effective_date: string; escrow_minor: number; note: string | null } | null;
};

/** עדכון מהחודש. Returns what ביטול writes back. */
export async function runAmountUpdate(client: RpcClient, update: AmountUpdate): Promise<AmountUndo> {
  if (update.kind === "escrow") {
    // One escrow change per loan and date (FLOW-1435): the owner's own change on the month's 1st is changed, not
    // replaced, and ביטול writes it back. The RPC finds that change under the loan's lock (FLOW-1447): one request.
    const result = await client.rpc("answer_loan_escrow_change", {
      p_loan_id: update.loanId,
      p_effective_date: update.effectiveDate,
      // The generated Args type the bigint as number.
      p_escrow_minor: Number(update.escrowMinor),
      p_note: "עדכון מהחודש (שינוי בסכום הקבוע)",
    });
    assertNoError(result);
    const answer = result.data as EscrowAnswer | null;
    if (answer == null || typeof answer.change_id !== "string") throw new Error("refused");
    const prior = answer.before;
    const before = prior == null ? null : { effectiveDate: prior.effective_date, escrowMinor: prior.escrow_minor, note: prior.note };
    return { kind: "escrow", loanId: update.loanId, changeId: answer.change_id, before };
  }
  const before = await runUsualAmount(client, { lineId: update.lineId, projectId: update.projectId, next: update.minor });
  return { kind: "usual", lineId: update.lineId, projectId: update.projectId, before };
}

/** ביטול of עדכון מהחודש. */
export async function undoAmountUpdate(client: RpcClient, undo: AmountUndo): Promise<void> {
  if (undo.kind === "escrow") {
    if (undo.before == null) {
      assertNoError(await client.rpc("delete_loan_payment_change", { p_change_id: undo.changeId }));
      return;
    }
    assertNoError(await client.rpc("save_loan_payment_change", {
      p_loan_id: undo.loanId,
      p_effective_date: undo.before.effectiveDate,
      p_escrow_minor: undo.before.escrowMinor,
      ...(undo.before.note == null ? {} : { p_note: undo.before.note }),
      p_change_id: undo.changeId,
    }));
    return;
  }
  await runUsualAmount(client, { lineId: undo.lineId, projectId: undo.projectId, next: undo.before });
}
