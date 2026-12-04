import { QueryClient, QueryObserver } from "@tanstack/react-query";
import { describe, expect, it } from "vitest";
import { invalidateKeys } from "../ledger-refetch";
import { lineSplitQueryKey } from "../line-split";
import { refreshSplitAfterWrite } from "./line-split-refresh";

/**
 * FLOW-1400: what a save leaves in `["line-split", id]`, on a real client with held answers. The transaction read
 * seeds the split as the app's does (seedLineSplit's rule: never over a read that arrived at or after the request).
 */
function held<T>() {
  let release: (value: T) => void = () => undefined;
  const promise = new Promise<T>((resolve) => { release = resolve; });
  return { promise, release };
}

function setup() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: 60_000 } } });
  const key = lineSplitQueryKey("a");
  const txnGate = held<undefined>();
  const calls = { txn: 0, split: 0 };
  client.setQueryData(["txn", "off", "a"], { id: "a" });
  client.setQueryData(key, "OLD", { updatedAt: 1 });
  const txnObserver = new QueryObserver(client, {
    queryKey: ["txn", "off", "a"],
    queryFn: async () => {
      const sentAt = Date.now();
      calls.txn += 1;
      await txnGate.promise;
      const state = client.getQueryState(key);
      if (!(state?.data !== undefined && state.dataUpdatedAt >= sentAt)) client.setQueryData(key, "NEW", { updatedAt: sentAt });
      return { id: "a" };
    },
  });
  // The books' invalidation (useInvalidateBooks).
  const invalidate = async (keys: readonly string[]) => {
    await client.invalidateQueries({ refetchType: "none" });
    await invalidateKeys(client, keys);
  };
  /** Mounting a split reader: it sends a read only for a stale split. */
  const reopen = async () => {
    const observer = new QueryObserver(client, {
      queryKey: key,
      queryFn: () => {
        calls.split += 1;
        return Promise.resolve("NEW");
      },
    });
    const stop = observer.subscribe(() => undefined);
    await new Promise((resolve) => setTimeout(resolve, 5));
    stop();
  };
  return { client, key, calls, txnGate, txnObserver, invalidate, reopen };
}

describe("refreshSplitAfterWrite (FLOW-1400)", () => {
  it("a seed that landed stays fresh: reopening sends no split read", async () => {
    const { client, key, calls, txnGate, txnObserver, invalidate, reopen } = setup();
    const stopTxn = txnObserver.subscribe(() => undefined);
    txnGate.release(undefined);
    await refreshSplitAfterWrite(client, invalidate, "a");
    expect(client.getQueryData(key)).toBe("NEW");
    expect(client.getQueryState(key)?.isInvalidated).toBe(false);
    await reopen();
    expect(calls.split).toBe(0);
    stopTxn();
  });

  it("a split read in flight at the save lands old after the transaction request: the next open reads again and ends on the new parts", async () => {
    const { client, key, calls, txnGate, txnObserver, invalidate, reopen } = setup();
    const oldRead = held<string>();
    const reader = new QueryObserver(client, {
      queryKey: key,
      queryFn: () => {
        calls.split += 1;
        return oldRead.promise;
      },
    });
    const stops = [txnObserver.subscribe(() => undefined), reader.subscribe(() => undefined)];
    // The cached split is stale (1970), so mounting sent the read, still out when the save starts.
    expect(client.getQueryState(key)?.fetchStatus).toBe("fetching");
    const done = refreshSplitAfterWrite(client, invalidate, "a");
    await new Promise((resolve) => setTimeout(resolve, 5));
    expect(calls.txn).toBe(1);
    // The old read lands after the transaction request was sent; its time makes the seed refuse and the split look seeded.
    oldRead.release("OLD");
    await new Promise((resolve) => setTimeout(resolve, 5));
    txnGate.release(undefined);
    await done;
    expect(client.getQueryData(key)).toBe("OLD");
    expect(client.getQueryState(key)?.isInvalidated).toBe(true);
    for (const stop of stops) stop();
    await reopen();
    expect(client.getQueryData(key)).toBe("NEW");
  });
});
