import type { QueryClient } from "@tanstack/react-query";
import { lineSplitQueryKey } from "../line-split";
import { LINE_SPLIT_KEYS } from "./line-split-parts";

/**
 * FLOW-1393: what a split save waits for. get_transaction's answer carries the line's parts and seeds
 * `["line-split", id]` (txn-line-split.ts), so the save waits for the transaction refetch alone and sends no
 * get_line_split. The split read is only marked stale then, so a mounted reader refetches if it needs to.
 * It is read again here only when no seed arrived: the answer carried no parts (an unreadable split) or the
 * seed did not load. A failed transaction refetch adds nothing to read: the note says the figures update on
 * the next load (FLOW-1375), and the split stays stale for that next load.
 *
 * Returns the toast's note: " · הנתונים יתעדכנו בטעינה הבאה" when the transaction read failed, or the fallback split
 * read failed (FLOW-1404), else "".
 * `invalidate` is the books' invalidation (`useInvalidateBooks`): it marks every read stale and refetches the keys.
 */
export async function refreshSplitAfterWrite(
  client: QueryClient,
  invalidate: (keys: readonly string[]) => Promise<void>,
  lineId: string,
): Promise<string> {
  const startedAt = Date.now();
  // A split read already out when the save starts can land after the transaction request was sent, with the old parts.
  const readInFlight = client.getQueryState(lineSplitQueryKey(lineId))?.fetchStatus === "fetching";
  // The company figures and the other split families refetch behind the leave (FLOW-1380).
  void invalidate(LINE_SPLIT_KEYS.filter((key) => key !== "line-split" && key !== "txn")).catch(() => undefined);
  await invalidate(["txn"]).catch(() => undefined);
  const txnFailed = client.getQueryCache().findAll({ queryKey: ["txn"] }).some((query) => query.queryKey[2] === lineId && query.state.status === "error");
  // FLOW-1400: a seed that landed is fresh and stays so. It is not marked stale again (the next mount of the split
  // read would send a get_line_split it already holds). `invalidate` marked every read stale before the refetch,
  // so a split with no seed, or one behind a failed transaction read, is stale already. The exception is a split
  // read that was in flight at the start: the old read's timestamp can make `seeded` true with the old parts (and
  // clears the stale mark), so the mark is made again, as before, and the next open reads the split.
  const seeded = (client.getQueryState(lineSplitQueryKey(lineId))?.dataUpdatedAt ?? 0) >= startedAt;
  let splitFailed = false;
  if (!seeded && !txnFailed) {
    await invalidate(["line-split"]).catch(() => undefined);
    // FLOW-1404: the fallback read failed too, so the split still holds the old parts. Only an error stamped by this
    // refetch counts, not one left from an earlier read.
    const after = client.getQueryState(lineSplitQueryKey(lineId));
    splitFailed = after?.status === "error" && after.errorUpdatedAt >= startedAt;
  } else if (readInFlight) await client.invalidateQueries({ queryKey: lineSplitQueryKey(lineId), refetchType: "none" });
  return txnFailed || splitFailed ? " · הנתונים יתעדכנו בטעינה הבאה" : "";
}
