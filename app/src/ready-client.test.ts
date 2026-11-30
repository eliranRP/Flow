import { beforeEach, describe, expect, it, vi } from "vitest";
import { createClient } from "@supabase/supabase-js";

const seen: Array<{ url: string; signal: AbortSignal | null | undefined; priority: boolean }> = [];
const client = createClient("https://x.supabase.co", "anon", {
  auth: { persistSession: false, autoRefreshToken: false },
  global: {
    fetch: (input, init) => {
      seen.push({ url: typeof input === "string" ? input : "", signal: init?.signal, priority: new Headers(init?.headers).has("x-flow-priority") });
      return Promise.resolve(new Response("[]", { headers: { "content-type": "application/json" } }));
    },
  },
});

vi.mock("./lib/supabase", () => ({ getSupabase: () => client }));
vi.mock("./load-read-schemas", () => ({ preloadReadSchemas: () => undefined }));
vi.mock("./wait-for-session", () => ({ waitForAccessToken: () => Promise.resolve() }));

const { readyClient } = await import("./ready-client");

describe("readyClient (FLOW-1348)", () => {
  beforeEach(() => {
    seen.length = 0;
  });

  it("with a signal, an rpc stops when the signal aborts, and a table read still works", async () => {
    const ac = new AbortController();
    const supabase = await readyClient({ signal: ac.signal });
    await supabase.rpc("list_unpaid" as never);
    await supabase.from("projects" as never).select("id");
    expect(seen).toHaveLength(2);
    // supabase-js hands fetch the signal it was given: aborting it aborts the request.
    expect(seen[0]?.signal?.aborted).toBe(false);
    ac.abort();
    expect(seen[0]?.signal?.aborted).toBe(true);
    expect(seen[1]?.signal?.aborted).toBeFalsy();
  });

  it("with priority, an rpc carries the cap's marker; without it, none does", async () => {
    const ac = new AbortController();
    await (await readyClient({ signal: ac.signal }, true)).rpc("month_forecast" as never);
    await (await readyClient({ signal: ac.signal })).rpc("list_unpaid" as never);
    expect(seen.map((s) => s.priority)).toEqual([true, false]);
  });

  it("a priority read with no signal still carries the cap's marker (FLOW-1363)", async () => {
    await (await readyClient(undefined, true)).rpc("month_forecast" as never);
    await (await readyClient()).rpc("list_unpaid" as never);
    expect(seen.map((s) => s.priority)).toEqual([true, false]);
    expect(seen.every((s) => s.signal == null)).toBe(true);
  });

  it("without a signal it is the client itself", async () => {
    expect(await readyClient()).toBe(client);
  });
});
