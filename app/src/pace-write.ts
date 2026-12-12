import type { RecurringPace } from "@flow/shared";
import { priorEnd } from "./end-date";
import type { RpcClient } from "./recurring-actions";
import { assertNoError } from "./use-write";
import type { PaceChoice } from "./ui/pace";

/**
 * The keys a recurring, pace or alert write changes: the schedule, the payment's switch, the late
 * bills and changes (the 20% ones and FLOW-1437's amount changes), the party's history and Home's rows. Shared by the list, the charge page and
 * the transaction page.
 */
export const RECURRING_KEYS = ["recurring-schedule", "payment-recurring", "missing-bills", "recurring-changes", "recurring-amount-changes", "party-charges", "home"];

/** FLOW-872: the end date a switch cleared, and when the switch wrote (the undo keeps an end date written after it). */
export type ClearedEnd = { endsOn: string; at: string };

/** A pick on the pace sheet: the payment, the choice, and the state before it (the undo writes it back). */
export type PaceWrite = {
  id: string;
  next: PaceChoice;
  before: { recurring: boolean; pace: RecurringPace };
  /** The charge's project when the page names one (decision 0189): a split line can feed several charges. */
  projectId?: string | null;
  /** A ביטול: it puts back the charge as it was, its end date included (FLOW-865). */
  undo?: boolean;
  /** On a ביטול: the end date the undone write's switch cleared (null: none), which goes back with the switch. */
  clearedEnd?: ClearedEnd | null;
};

/** The end date set_payment_recurring cleared, with the time it wrote; null when it cleared none. */
function clearedOf(data: unknown): ClearedEnd | null {
  const endsOn = priorEnd(data);
  const at = data != null && typeof data === "object" && "written_at" in data && typeof data.written_at === "string" ? data.written_at : null;
  return endsOn == null || at == null ? null : { endsOn, at };
}

/**
 * The RPCs of one pace pick (FLOW-415, decision 0175). לא קבוע clears the switch and has no pace;
 * a pace on a payment that is not recurring turns the switch on first, then sets the pace.
 * FLOW-865: turning the switch on clears an end date that has passed. Returns that date with the time of the write
 * (null: none), which the pick's ביטול puts back. FLOW-872: a ביטול sets the switch back in one server call
 * (undo_payment_recurring), which puts back the end date only when the owner wrote or cleared none since the
 * write, and, turning the switch on again, keeps the charge's end date.
 */
export async function runPaceChange(client: RpcClient, change: PaceWrite): Promise<ClearedEnd | null> {
  const project = change.projectId == null ? {} : { p_project_id: change.projectId };
  const undoSwitch = async (recurring: boolean, cleared: ClearedEnd | null) => {
    const end = cleared == null ? {} : { p_ends_on: cleared.endsOn, p_written_at: cleared.at };
    assertNoError(await client.rpc("undo_payment_recurring", { p_id: change.id, p_recurring: recurring, ...end, ...project }));
  };
  if (change.next === "never") {
    if (change.undo) await undoSwitch(false, change.clearedEnd ?? null);
    else assertNoError(await client.rpc("set_payment_recurring", { p_id: change.id, p_recurring: false, ...project }));
    return null;
  }
  let cleared: ClearedEnd | null = null;
  if (!change.before.recurring) {
    if (change.undo) {
      await undoSwitch(true, null);
    } else {
      const result = await client.rpc("set_payment_recurring", { p_id: change.id, p_recurring: true, ...project });
      assertNoError(result);
      cleared = clearedOf(result.data);
    }
  }
  assertNoError(await client.rpc("set_payment_pace", { p_id: change.id, p_pace: change.next, ...project }));
  return cleared;
}
