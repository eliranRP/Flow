import { describe, expect, it, vi } from "vitest";
import { createClient } from "@supabase/supabase-js";
import { MAX_REST_IN_FLIGHT, PRIORITY_HEADER, withReadCap } from "./read-cap";

type Call = {
  url: string;
  signal?: AbortSignal | null;
  headers: Headers;
  resolve: () => void;
  reject: (e: Error) => void;
};

function fake() {
  const calls: Call[] = [];
  let inFlight = 0;
  let peak = 0;
  const fetchFn = ((input: RequestInfo | URL, init?: RequestInit) =>
    new Promise<Response>((resolve, reject) => {
      inFlight += 1;
      peak = Math.max(peak, inFlight);
      let over = false;
      const done = (): void => {
        if (!over) inFlight -= 1;
        over = true;
      };
      // A real fetch rejects with the signal's reason when the signal aborts.
      init?.signal?.addEventListener("abort", () => {
        done();
        reject(init.signal?.reason as Error);
      });
      calls.push({
        url: input as string,
        signal: init?.signal,
        headers: new Headers(init?.headers),
        resolve: () => {
          done();
          resolve(new Response("{}"));
        },
        reject: (e) => {
          done();
          reject(e);
        },
      });
    })) as typeof fetch;
  return { calls, fetchFn, peak: () => peak };
}

const REST = "https://x.supabase.co/rest/v1/t";
const tick = () => new Promise((r) => setTimeout(r, 0));

describe("withReadCap", () => {
  it("never has more than N in flight and starts the rest first in, first out", async () => {
    const f = fake();
    const cap = withReadCap(f.fetchFn, 2);
    const ps = [1, 2, 3, 4, 5].map((i) => cap(`${REST}?i=${String(i)}`));
    expect(f.calls.map((c) => c.url.slice(-1))).toEqual(["1", "2"]);
    f.calls[0]?.resolve();
    await tick();
    expect(f.calls.map((c) => c.url.slice(-1))).toEqual(["1", "2", "3"]);
    f.calls[1]?.resolve();
    f.calls[2]?.resolve();
    await tick();
    expect(f.calls.map((c) => c.url.slice(-1))).toEqual([
      "1",
      "2",
      "3",
      "4",
      "5",
    ]);
    f.calls[3]?.resolve();
    f.calls[4]?.resolve();
    await Promise.all(ps);
    expect(f.peak()).toBe(2);
  });

  it("an abort while queued rejects with an AbortError and never calls fetch", async () => {
    const f = fake();
    const cap = withReadCap(f.fetchFn, 1);
    const first = cap(`${REST}?i=1`);
    const ac = new AbortController();
    const queued = cap(`${REST}?i=2`, { signal: ac.signal });
    const third = cap(`${REST}?i=3`);
    ac.abort();
    await expect(queued).rejects.toMatchObject({ name: "AbortError" });
    f.calls[0]?.resolve();
    await first;
    await tick();
    expect(f.calls.map((c) => c.url.slice(-1))).toEqual(["1", "3"]);
    f.calls[1]?.resolve();
    await third;
  });

  it("an already-aborted request is never sent or queued", async () => {
    const f = fake();
    const cap = withReadCap(f.fetchFn, 1);
    const first = cap(`${REST}?i=1`);
    const ac = new AbortController();
    ac.abort();
    await expect(
      cap(`${REST}?i=2`, { signal: ac.signal }),
    ).rejects.toMatchObject({ name: "AbortError" });
    f.calls[0]?.resolve();
    await first;
    expect(f.calls).toHaveLength(1);
  });

  it("an abort while in flight releases the slot", async () => {
    const f = fake();
    const cap = withReadCap(f.fetchFn, 1);
    const ac = new AbortController();
    const first = cap(`${REST}?i=1`, { signal: ac.signal });
    const second = cap(`${REST}?i=2`);
    expect(f.calls).toHaveLength(1);
    ac.abort();
    f.calls[0]?.reject(new DOMException("aborted", "AbortError"));
    await expect(first).rejects.toMatchObject({ name: "AbortError" });
    await tick();
    expect(f.calls).toHaveLength(2);
    f.calls[1]?.resolve();
    await second;
  });

  it("a rejected fetch releases the slot", async () => {
    const f = fake();
    const cap = withReadCap(f.fetchFn, 1);
    const first = cap(`${REST}?i=1`);
    const second = cap(`${REST}?i=2`);
    f.calls[0]?.reject(new TypeError("network"));
    await expect(first).rejects.toThrow("network");
    await tick();
    expect(f.calls).toHaveLength(2);
    f.calls[1]?.resolve();
    await second;
  });

  it("auth, storage, functions and realtime go straight through, even with the cap full", () => {
    const f = fake();
    const cap = withReadCap(f.fetchFn, 1);
    void cap(`${REST}?i=1`);
    void cap("https://x.supabase.co/auth/v1/token?grant_type=refresh_token");
    void cap("https://x.supabase.co/storage/v1/object/a");
    void cap("https://x.supabase.co/functions/v1/f");
    expect(f.calls).toHaveLength(4);
  });
});

describe("withReadCap, writes", () => {
  it("a write goes out at once, ahead of the queued reads, and takes no slot", async () => {
    const f = fake();
    const cap = withReadCap(f.fetchFn, 1);
    const first = cap(`${REST}?i=1`);
    const queued = cap(`${REST}?i=2`);
    const writes = [
      cap(`${REST}?id=eq.1`, { method: "PATCH" }),
      cap(`${REST}?id=eq.1`, { method: "DELETE" }),
      cap(REST, { method: "POST" }),
      cap("https://x.supabase.co/rest/v1/rpc/approve_review_item", {
        method: "POST",
      }),
      cap("https://x.supabase.co/rest/v1/rpc/a_future_rpc", { method: "POST" }),
    ];
    expect(f.calls.map((c) => c.url.split("/rest/v1/")[1])).toEqual([
      "t?i=1",
      "t?id=eq.1",
      "t?id=eq.1",
      "t",
      "rpc/approve_review_item",
      "rpc/a_future_rpc",
    ]);
    expect(f.calls).toHaveLength(6);
    f.calls.slice(1).forEach((c) => {
      c.resolve();
    });
    await Promise.all(writes);
    f.calls[0]?.resolve();
    await first;
    await tick();
    expect(f.calls).toHaveLength(7);
    f.calls[6]?.resolve();
    await queued;
  });

  it("a known read RPC POST, a GET and a HEAD are reads and wait", () => {
    const f = fake();
    const cap = withReadCap(f.fetchFn, 1);
    void cap(`${REST}?i=1`);
    void cap("https://x.supabase.co/rest/v1/rpc/get_dashboard", {
      method: "POST",
    });
    void cap("https://x.supabase.co/rest/v1/rpc/month_forecast", {
      method: "POST",
    });
    void cap(`${REST}?select=id`, { method: "GET" });
    void cap(`${REST}?select=id`, { method: "HEAD" });
    expect(f.calls).toHaveLength(1);
  });
});

describe("withReadCap, the time limit", () => {
  it("a request with no answer frees its slot after the limit, rejects with a TimeoutError and is not sent again", async () => {
    vi.useFakeTimers();
    try {
      const f = fake();
      const cap = withReadCap(f.fetchFn, 1, 1000);
      const hung = cap(`${REST}?i=1`);
      const hungResult = hung.catch((e: unknown) => e);
      const next = cap(`${REST}?i=2`);
      expect(f.calls).toHaveLength(1);
      await vi.advanceTimersByTimeAsync(999);
      expect(f.calls).toHaveLength(1);
      await vi.advanceTimersByTimeAsync(1);
      expect(await hungResult).toMatchObject({ name: "TimeoutError" });
      expect(f.calls).toHaveLength(2);
      expect(f.calls[0]?.signal?.aborted).toBe(true);
      f.calls[1]?.resolve();
      await next;
      expect(f.calls).toHaveLength(2);
    } finally {
      vi.useRealTimers();
    }
  });

  it("an answer in time clears the timer, and the time is counted from the send, not the queueing", async () => {
    vi.useFakeTimers();
    try {
      const f = fake();
      const cap = withReadCap(f.fetchFn, 1, 1000);
      const first = cap(`${REST}?i=1`);
      const second = cap(`${REST}?i=2`);
      await vi.advanceTimersByTimeAsync(900);
      f.calls[0]?.resolve();
      await first;
      await vi.advanceTimersByTimeAsync(900);
      expect(f.calls).toHaveLength(2);
      expect(f.calls[1]?.signal?.aborted).toBe(false);
      f.calls[1]?.resolve();
      await second;
      expect(vi.getTimerCount()).toBe(0);
    } finally {
      vi.useRealTimers();
    }
  });

  it("the caller's abort of a sent request frees the slot at once, and its signal reaches fetch", async () => {
    const f = fake();
    const cap = withReadCap(f.fetchFn, 1);
    const ac = new AbortController();
    const first = cap(`${REST}?i=1`, { signal: ac.signal });
    const second = cap(`${REST}?i=2`);
    ac.abort();
    await expect(first).rejects.toMatchObject({ name: "AbortError" });
    expect(f.calls[0]?.signal?.aborted).toBe(true);
    expect(f.calls).toHaveLength(2);
    f.calls[1]?.resolve();
    await second;
  });

  it("an RPC that is not a known read is a write: no queue, no time limit", async () => {
    vi.useFakeTimers();
    try {
      const f = fake();
      const cap = withReadCap(f.fetchFn, 1, 1000);
      const read = cap(`${REST}?i=1`);
      const write = cap(
        "https://x.supabase.co/rest/v1/rpc/approve_review_item",
        { method: "POST" },
      );
      const readOutcome = read.catch((e: unknown) => e);
      expect(f.calls).toHaveLength(2);
      await vi.advanceTimersByTimeAsync(5000);
      expect(f.calls[1]?.signal).toBeUndefined();
      f.calls[1]?.resolve();
      await expect(write).resolves.toBeInstanceOf(Response);
      expect(await readOutcome).toMatchObject({ name: "TimeoutError" });
    } finally {
      vi.useRealTimers();
    }
  });

  it("a write is not time-limited", async () => {
    vi.useFakeTimers();
    try {
      const f = fake();
      const cap = withReadCap(f.fetchFn, 1, 1000);
      const write = cap(REST, { method: "POST" });
      await vi.advanceTimersByTimeAsync(5000);
      f.calls[0]?.resolve();
      await expect(write).resolves.toBeInstanceOf(Response);
    } finally {
      vi.useRealTimers();
    }
  });
});

describe("supabase client", () => {
  it("23 parallel rpc calls never exceed the cap", async () => {
    const f = fake();
    const client = createClient("https://x.supabase.co", "anon", {
      auth: { persistSession: false, autoRefreshToken: false },
      global: { fetch: withReadCap(f.fetchFn) },
    });
    const ps = Array.from({ length: 23 }, (_, i) =>
      Promise.resolve(client.rpc("get_home" as never, { i } as never)),
    );
    let done = 0;
    while (done < 23) {
      await vi.waitFor(() => {
        expect(f.calls.length).toBeGreaterThan(done);
      });
      await tick();
      expect(f.calls.length - done).toBeLessThanOrEqual(MAX_REST_IN_FLIGHT);
      const batch = f.calls.slice(done);
      for (const c of batch) c.resolve();
      done += batch.length;
    }
    await Promise.all(ps);
    expect(f.peak()).toBe(MAX_REST_IN_FLIGHT);
  });

  it("frees the slot when the fetch throws before returning a promise", async () => {
    let throwNext = true;
    const run = vi.fn(() => {
      if (throwNext) {
        throwNext = false;
        throw new TypeError("bad input");
      }
      return Promise.resolve(new Response("{}"));
    }) as unknown as typeof fetch;
    const cap = withReadCap(run, 1);
    await expect(cap(REST)).rejects.toThrow("bad input");
    await expect(cap(REST)).resolves.toBeInstanceOf(Response);
  });
});

describe("withReadCap priority (FLOW-1346)", () => {
  const prio = { headers: { [PRIORITY_HEADER]: "1" } };
  const urls = (f: ReturnType<typeof fake>) => f.calls.map((c) => c.url.slice(-1));

  it("a priority read goes ahead of every queued normal read, first in, first out within each lane", async () => {
    const f = fake();
    const cap = withReadCap(f.fetchFn, 1);
    const ps = [
      cap(`${REST}?i=1`),
      cap(`${REST}?i=2`),
      cap(`${REST}?i=3`),
      cap(`${REST}?i=4`, prio),
      cap(`${REST}?i=5`, prio),
    ];
    // The first request was already sent: a priority read never pre-empts it.
    expect(urls(f)).toEqual(["1"]);
    for (let i = 0; i < 4; i++) {
      f.calls[i]?.resolve();
      await tick();
    }
    expect(urls(f)).toEqual(["1", "4", "5", "2", "3"]);
    f.calls[4]?.resolve();
    await Promise.all(ps);
  });

  it("a free slot sends a priority read at once, and the marker never reaches fetch", async () => {
    const f = fake();
    const cap = withReadCap(f.fetchFn, 2);
    const p = cap(`${REST}?i=1`, { headers: { [PRIORITY_HEADER]: "1", "x-flow-company": "c" } });
    const q = cap(`${REST}?i=2`, prio);
    expect(urls(f)).toEqual(["1", "2"]);
    expect(f.calls[0]?.headers.has(PRIORITY_HEADER)).toBe(false);
    expect(f.calls[0]?.headers.get("x-flow-company")).toBe("c");
    expect(f.calls[1]?.headers.has(PRIORITY_HEADER)).toBe(false);
    f.calls[0]?.resolve();
    f.calls[1]?.resolve();
    await Promise.all([p, q]);
  });

  it("an aborted queued priority read leaves its lane", async () => {
    const f = fake();
    const cap = withReadCap(f.fetchFn, 1);
    const first = cap(`${REST}?i=1`);
    const ac = new AbortController();
    const queued = cap(`${REST}?i=2`, { ...prio, signal: ac.signal });
    const normal = cap(`${REST}?i=3`);
    ac.abort();
    await expect(queued).rejects.toMatchObject({ name: "AbortError" });
    f.calls[0]?.resolve();
    await tick();
    expect(urls(f)).toEqual(["1", "3"]);
    f.calls[1]?.resolve();
    await Promise.all([first, normal]);
  });
});
