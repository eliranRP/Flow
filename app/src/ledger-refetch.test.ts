import { QueryClient, QueryObserver } from "@tanstack/react-query";
import { describe, expect, it } from "vitest";
import { invalidateKeys } from "./ledger-refetch";

/**
 * FLOW-1400: a line's split read rides on its transaction read when both are on screen. The reads here are
 * plain counters: the transaction read seeds the split read as the app's does (use-books.ts), or does not.
 */
async function setup(options: { splitOn?: string[]; txnOn?: string[]; seeds?: boolean } = {}) {
  const { splitOn = ["a"], txnOn = ["a"], seeds = true } = options;
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: 60_000 } } });
  const count = { txn: 0, split: 0 };
  const watchers: Array<() => void> = [];
  for (const id of ["a", "b"]) {
    client.setQueryData(["txn", "off", id], { id });
    client.setQueryData(["line-split", id], { id }, { updatedAt: 1 });
  }
  for (const id of txnOn) {
    const observer = new QueryObserver(client, {
      queryKey: ["txn", "off", id],
      queryFn: () => {
        count.txn += 1;
        if (seeds) client.setQueryData(["line-split", id], { id, seeded: true }, { updatedAt: Date.now() });
        return Promise.resolve({ id });
      },
    });
    watchers.push(observer.subscribe(() => undefined));
  }
  for (const id of splitOn) {
    const observer = new QueryObserver(client, {
      queryKey: ["line-split", id],
      queryFn: () => {
        count.split += 1;
        return Promise.resolve({ id });
      },
    });
    watchers.push(observer.subscribe(() => undefined));
  }
  // The observers fetch what is stale as they mount; the test counts from after that, from a split read cached long ago.
  await new Promise((resolve) => setTimeout(resolve, 5));
  count.txn = 0;
  count.split = 0;
  for (const id of ["a", "b"]) client.setQueryData(["line-split", id], { id }, { updatedAt: 1 });
  return { client, count, stop: () => { for (const stop of watchers) stop(); } };
}

describe("invalidateKeys (FLOW-1400)", () => {
  it("one request covers the transaction and its split when both are on screen", async () => {
    const { client, count, stop } = await setup();
    await invalidateKeys(client, ["line-split", "txn"]);
    expect(count).toEqual({ txn: 1, split: 0 });
    // The seed is fresh, so a reader mounted later sends nothing either.
    expect(client.getQueryState(["line-split", "a"])?.isInvalidated).toBe(false);
    stop();
  });

  it("reads the split too when the transaction answer left no seed", async () => {
    const { client, count, stop } = await setup({ seeds: false });
    await invalidateKeys(client, ["txn", "line-split"]);
    expect(count).toEqual({ txn: 1, split: 1 });
    stop();
  });

  it("reads a split at once when no transaction read of that line is on screen (Review's summary)", async () => {
    const { client, count, stop } = await setup({ txnOn: [], splitOn: ["a"] });
    await invalidateKeys(client, ["line-split", "txn"]);
    expect(count).toEqual({ txn: 0, split: 1 });
    stop();
  });

  it("a split of another line than the one on screen is not covered", async () => {
    const { client, count, stop } = await setup({ txnOn: ["a"], splitOn: ["b"] });
    await invalidateKeys(client, ["line-split", "txn"]);
    expect(count).toEqual({ txn: 1, split: 1 });
    stop();
  });

  it("marks a split read nobody watches stale, with no request", async () => {
    const { client, count, stop } = await setup({ splitOn: [], txnOn: [], seeds: false });
    await invalidateKeys(client, ["line-split", "txn"]);
    expect(count).toEqual({ txn: 0, split: 0 });
    expect(client.getQueryState(["line-split", "a"])?.isInvalidated).toBe(true);
    stop();
  });

  it("keys that do not name both refetch as they did", async () => {
    const { client, count, stop } = await setup();
    await invalidateKeys(client, ["line-split"]);
    expect(count).toEqual({ txn: 0, split: 1 });
    await invalidateKeys(client, ["txn"]);
    expect(count.txn).toBe(1);
    stop();
  });

  it("a cached transaction read nobody watches does not cover a split: its refetch is sent in the same tick", async () => {
    // Review's summary: the line's transaction read is cached but inactive, so no transaction answer is coming.
    const { client, count, stop } = await setup({ txnOn: [], splitOn: ["a"] });
    const done = invalidateKeys(client, ["line-split", "txn"]);
    // A covered split would wait for the transaction read; this one goes with the invalidation.
    expect(count).toEqual({ txn: 0, split: 1 });
    await done;
    expect(count).toEqual({ txn: 0, split: 1 });
    stop();
  });
});

/**
 * FLOW-1400 r1: a split read already in flight when both keys are invalidated carries the old parts. Landing after
 * the transaction request was sent, it would be stamped later than the transaction answer's seed, which is then
 * refused (a seed never outranks a newer read, txn-line-split.ts), and the old parts would stay fresh with nothing
 * to refetch them. So an in-flight split read is refetched at once (cancelled and sent again), as a per-key
 * refetch does. A real client with held answers.
 */
function held<T>() {
  let release: (value: T) => void = () => undefined;
  const promise = new Promise<T>((resolve) => { release = resolve; });
  return { promise, release };
}

describe("invalidateKeys with a split read in flight (FLOW-1400 r1)", () => {
  it("ends on the new parts when the old read lands after the transaction request was sent", async () => {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: 60_000 } } });
    const oldRead = held<string>();
    const txnGate = held<undefined>();
    const calls = { txn: 0, split: 0 };
    client.setQueryData(["txn", "off", "a"], { id: "a" });
    client.setQueryData(["line-split", "a"], "OLD", { updatedAt: 1 });
    const txnObserver = new QueryObserver(client, {
      queryKey: ["txn", "off", "a"],
      queryFn: async () => {
        const sentAt = Date.now();
        calls.txn += 1;
        await txnGate.promise;
        // The seed's own rule (seedLineSplit): never over a read that arrived at that time or later.
        const state = client.getQueryState(["line-split", "a"]);
        if (!(state?.data !== undefined && state.dataUpdatedAt >= sentAt)) client.setQueryData(["line-split", "a"], "NEW", { updatedAt: sentAt });
        return { id: "a" };
      },
    });
    const splitObserver = new QueryObserver(client, {
      queryKey: ["line-split", "a"],
      queryFn: () => {
        calls.split += 1;
        return calls.split === 1 ? oldRead.promise : Promise.resolve("NEW");
      },
    });
    const stops = [txnObserver.subscribe(() => undefined), splitObserver.subscribe(() => undefined)];
    // Mounting sends the stale split read (the old one, held); the transaction is fresh.
    expect(calls).toEqual({ txn: 0, split: 1 });
    expect(client.getQueryState(["line-split", "a"])?.fetchStatus).toBe("fetching");
    const done = invalidateKeys(client, ["line-split", "txn"]);
    expect(calls.txn).toBe(1);
    // The old read lands after the transaction request went out, then the transaction answers.
    oldRead.release("OLD");
    await new Promise((resolve) => setTimeout(resolve, 5));
    txnGate.release(undefined);
    await done;
    expect(client.getQueryData(["line-split", "a"])).toBe("NEW");
    for (const stop of stops) stop();
  });
});
