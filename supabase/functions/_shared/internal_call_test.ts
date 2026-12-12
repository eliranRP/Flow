// FLOW-877: the calls to SUPABASE_URL that carry the service key or the cron secret refuse a redirect and give up
// after a timeout; the functions' JSON answers say nosniff. Invented ids only.
import { assertEquals } from "jsr:@std/assert@1.0.19";
import { internalCall, json } from "./http.ts";
import { readJevApiKey } from "./jev_key.ts";
import { kickJev } from "./jev_kick.ts";
import { createTagJobStore } from "./jev_tag_rest.ts";

type Seen = { url: string; init: RequestInit };

function spy(answer: () => Response) {
  const seen: Seen[] = [];
  const fetch = (url: string, init?: RequestInit) => {
    seen.push({ url, init: init ?? {} });
    return Promise.resolve(answer());
  };
  return { seen, fetch };
}

const bounded = (seen: Seen[]) => seen.map((call) => [call.init.redirect, call.init.signal instanceof AbortSignal]);

Deno.test("a function's JSON answer says nosniff", () => {
  assertEquals(json({ ok: true }).headers.get("x-content-type-options"), "nosniff");
  assertEquals(json({ error: "x" }, 500).headers.get("content-type"), "application/json");
});

Deno.test("internalCall refuses a redirect and aborts after its timeout", async () => {
  const init = internalCall(1);
  assertEquals(init.redirect, "error");
  await new Promise((resolve) => setTimeout(resolve, 20));
  assertEquals(init.signal.aborted, true);
});

Deno.test("the Jev kick, signed with the cron secret, refuses a redirect and has a timeout", async () => {
  const { seen, fetch } = spy(() => new Response("{}"));
  await kickJev(fetch, "https://example.supabase.co", "cron-secret", null);
  assertEquals(bounded(seen), [["error", true]]);
});

Deno.test("the Jev key read, with the service key, refuses a redirect and has a timeout", async () => {
  const { seen, fetch } = spy(() => Response.json("jev-key-example"));
  await readJevApiKey({ fetch, supabaseUrl: "https://example.supabase.co", serviceKey: "service-example" }).catch(() => null);
  assertEquals(bounded(seen), [["error", true]]);
});

Deno.test("the tag job's store calls, with the service key, refuse a redirect and have a timeout", async () => {
  const { seen, fetch } = spy(() => Response.json(null));
  const store = createTagJobStore(fetch, "https://example.supabase.co", "service-example");
  await store.releaseLease("run-877");
  assertEquals(bounded(seen), [["error", true]]);
});
