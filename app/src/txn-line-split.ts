import type { TransactionDetail } from "@flow/shared";
import type { QueryClient } from "@tanstack/react-query";
import { parseLineSplit, type LineSplitRead } from "./line-split";

/**
 * FLOW-1377 (the owner's pick, 2026-12-02): a split line's parts come in `get_transaction`'s answer
 * (`line_split`), so the transaction page draws them with the card and the split editor opens with no
 * `get_line_split` read of its own. This module turns that answer into the `LineSplitRead` both read.
 */

/** `useLineSplitQuery`'s key (screens/line-split.tsx), kept here so the Home entry does not import the screen. A test pins the two together. */
export function seededLineSplitKey(transactionId: string) {
  return ["line-split", transactionId] as const;
}

/**
 * The line's split as `get_transaction` answered it. A line with no `line_split` has no split parts: the
 * empty read `get_line_split` gives it. null when the answer could not be read, so the parts are unknown
 * (nothing is drawn or seeded, and the editor reads them itself).
 */
export function lineSplitOf(txn: NonNullable<TransactionDetail>): LineSplitRead | null {
  if (txn.line_split === null) return null;
  const currency = txn.currency ?? "ILS";
  const lineMinor = txn.amount_net < 0n ? -txn.amount_net : txn.amount_net;
  if (txn.line_split === undefined) return { currency, lineMinor, parts: [], partsMatch: true };
  try {
    return parseLineSplit({
      currency,
      line_minor: lineMinor.toString(),
      parts: txn.line_split.parts,
      parts_match: txn.line_split.parts_match,
    });
  } catch {
    return null;
  }
}

/**
 * Put the answer's split under `["line-split", id]`, as if `get_line_split` had answered, stamped with the
 * time the answer arrived. A read already cached that arrived at that time or later is left alone, so a
 * seed is never fresher than a real read; the query client's stale time then keeps the editor from
 * asking again.
 */
export function seedLineSplit(client: QueryClient, txn: NonNullable<TransactionDetail>, answeredAt: number): void {
  const read = lineSplitOf(txn);
  if (read == null) return;
  const key = seededLineSplitKey(txn.id);
  const state = client.getQueryState(key);
  if (state?.data !== undefined && state.dataUpdatedAt >= answeredAt) return;
  client.setQueryData(key, read, { updatedAt: answeredAt });
}
