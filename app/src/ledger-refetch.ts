import type { Query, QueryClient } from "@tanstack/react-query";

/**
 * Marks the reads under `keys` stale and refetches the ones on screen (the books' invalidation, and the
 * focus refresh of decision 0080).
 *
 * FLOW-1400: `get_transaction`'s answer carries a split line's parts and seeds `["line-split", id]`
 * (txn-line-split.ts), so when a line's transaction read is on screen, its split read is not refetched beside
 * it: one request covers both. The split read is refetched only when the transaction answer left no fresh seed
 * (the parts were unreadable, or the read failed), and at once when no transaction read of that line is on
 * screen (Review's summary), and also when the split read is in flight (its answer would predate the change and
 * block the seed). Keys that do not name both refetch each key as before.
 */
export function invalidateKeys(client: QueryClient, keys: readonly string[]): Promise<unknown> {
  if (!keys.includes("txn") || !keys.includes("line-split")) {
    return Promise.all(keys.map((key) => client.invalidateQueries({ queryKey: [key] })));
  }
  const startedAt = Date.now();
  // Every split read is marked stale first: the transaction answer's seed (fresh) then clears the mark of its own line.
  const marked = client.invalidateQueries({ queryKey: ["line-split"], refetchType: "none" });
  const started = new Map(keys.filter((key) => key !== "line-split").map((key) => [key, client.invalidateQueries({ queryKey: [key] })]));
  return Promise.all([marked, ...started.values(), refetchSplits(client, started.get("txn") ?? Promise.resolve(), startedAt)]);
}

/** Refetches the split reads on screen that no transaction refetch covers; every split read is marked stale already. */
async function refetchSplits(client: QueryClient, txnDone: Promise<unknown>, startedAt: number): Promise<void> {
  const cache = client.getQueryCache();
  const covered = (id: unknown) => cache.findAll({ queryKey: ["txn"] }).some((query) => query.queryKey[2] === id && query.isActive());
  const waiting: Query[] = [];
  const now: Query[] = [];
  for (const query of cache.findAll({ queryKey: ["line-split"] })) {
    if (!query.isActive()) continue;
    // A split read already in flight is refetched at once: that cancels it and sends it again, as a plain refetch does.
    // Only marked stale, it would land after the transaction request was sent with the old parts, stamped later than
    // the transaction answer's seed, which would then be refused; and the split would stay fresh on the old parts.
    (covered(query.queryKey[1]) && query.state.fetchStatus !== "fetching" ? waiting : now).push(query);
  }
  await Promise.all(now.map((query) => client.invalidateQueries({ queryKey: query.queryKey, exact: true })));
  if (waiting.length === 0) return;
  await txnDone.catch(() => undefined);
  // A seed lands stamped with its request's start, which is never before `startedAt`; it also clears the stale mark.
  const unseeded = waiting.filter((query) => query.state.dataUpdatedAt < startedAt);
  await Promise.all(unseeded.map((query) => client.invalidateQueries({ queryKey: query.queryKey, exact: true })));
}
