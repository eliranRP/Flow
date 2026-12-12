// Flow MCP handler tests (FLOW-877): every call the handler makes to SUPABASE_URL refuses a redirect and has a
// timeout, and its JSON answers are never sniffed. Invented ids only.
import { handle } from "./handler.ts";
import { assert, assertEquals, env } from "./handler_test_support.ts";

type Seen = { url: string; init: RequestInit };

function spyDeps(seen: Seen[]) {
  return {
    env: (name: string) => env[name],
    fetch: (input: string, init?: RequestInit) => {
      seen.push({ url: input, init: init ?? {} });
      if (input.endsWith("/auth/v1/user")) return Promise.resolve(new Response(JSON.stringify({ id: "user-1" })));
      if (input.endsWith("/bump_report_rate")) return Promise.resolve(new Response(JSON.stringify({ allowed: true, retry_after_seconds: 0 })));
      if (input.endsWith("/store_mcp_credential")) {
        return Promise.resolve(new Response(JSON.stringify("11111111-1111-4000-8000-000000000001")));
      }
      return Promise.resolve(new Response("[]"));
    },
  };
}

const appPost = (path: string, body: unknown) =>
  new Request(`http://127.0.0.1:54321/functions/v1/flow-mcp/${path}`, {
    method: "POST",
    headers: { origin: "https://flow-app-dx5.pages.dev", authorization: "Bearer app-jwt", "content-type": "application/json" },
    body: JSON.stringify(body),
  });

function assertBounded(seen: Seen[], label: string) {
  const internal = seen.filter((call) => call.url.startsWith(env.SUPABASE_URL));
  assert(internal.length > 0, `${label}: the handler called SUPABASE_URL`);
  for (const call of internal) {
    const path = new URL(call.url).pathname;
    assertEquals(call.init.redirect, "error", `${label} ${path}: redirect`);
    assert(call.init.signal instanceof AbortSignal, `${label} ${path}: a timeout signal`);
  }
}

Deno.test("mint's getUser and service-key calls refuse a redirect and time out", async () => {
  const seen: Seen[] = [];
  const response = await handle(appPost("mint", { scope: "read" }), spyDeps(seen));
  assertEquals(response.status, 200, "mint");
  assert(seen.some((call) => call.url.endsWith("/auth/v1/user")), "getUser was called");
  assert(seen.some((call) => call.url.endsWith("/rest/v1/rpc/store_mcp_credential")), "the service-key rpc was called");
  assertBounded(seen, "mint");
});

Deno.test("the report route's reads as the user refuse a redirect and time out", async () => {
  const seen: Seen[] = [];
  await handle(appPost("report", { kind: "pnl" }), spyDeps(seen));
  assert(seen.some((call) => call.url.includes("/rest/v1/rpc/") && new Headers(call.init.headers).get("authorization") === "Bearer app-jwt"),
    "a read as the user was made");
  assertBounded(seen, "report");
});

Deno.test("a JSON answer says nosniff", async () => {
  const get = await handle(new Request("http://127.0.0.1:54321/functions/v1/flow-mcp", { method: "GET" }));
  assertEquals(get.status, 405, "GET");
  assertEquals(get.headers.get("x-content-type-options"), "nosniff", "nosniff");
  const minted = await handle(appPost("mint", { scope: "read" }), spyDeps([]));
  assertEquals(minted.headers.get("x-content-type-options"), "nosniff", "mint nosniff");
});
