import type { QueryClient } from "@tanstack/react-query";
import { RECURRING_KEYS } from "./pace-write";
import type { LoanPatch } from "./screens/loan-detail-store";

/**
 * FLOW-1444: what a loan write refetches. The loan page's reads always follow a write; the recurring reads (RECURRING_KEYS)
 * follow only the writes that change what they read. Read from the live SQL (recurring_charges, the recurring reads
 * built on it, and recurring_amount_changes): they read the loan's status and currency, its schedule rows (private
 * columns rebuilt by loan_schedule_rebuild from the terms, the rates and the escrow changes), and, for
 * recurring_amount_changes, the loan's name. The loan's project, its part categories and its closing paid amount are
 * not read by any recurring read, so a write that only changes those does not refetch them.
 */
const LOAN_READ_KEYS = ["loans", "project", "dashboard", "categories"] as const;

/** The patch fields a recurring read follows (the schedule's terms, the status). Their columns feed loan_schedule_rows or ln.status. */
const RECURRING_PATCH_FIELDS = ["status", "kind", "interestOnlyMonths", "amortizationMonths", "termMonths", "paymentMinor", "escrowMinor"] as const satisfies readonly (keyof LoanPatch)[];

/** Whether a loan patch changes a field a recurring read uses. A field left out (undefined) is not written, so it does not count. */
export function patchReadsRecurring(patch: LoanPatch): boolean {
  return RECURRING_PATCH_FIELDS.some((field) => patch[field] !== undefined);
}

/** The keys a loan write refetches: the loan's reads, and the recurring reads when the write changes them. */
function loanWriteKeys(recurring: boolean): readonly string[] {
  return recurring ? [...LOAN_READ_KEYS, ...RECURRING_KEYS] : [...LOAN_READ_KEYS];
}

/** Refetches what a loan write changes. */
export async function refreshLoanReads(client: QueryClient, recurring: boolean): Promise<void> {
  await Promise.all(loanWriteKeys(recurring).map((key) => client.invalidateQueries({ queryKey: [key] })));
}
