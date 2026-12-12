// flow-mcp. Stateless MCP 2025-06-18, plus mint, revoke, restore, and status (the owner's keys, FLOW-939). The session id only
// stamps the tool list a session saw, so a stale session hears list_changed (decision 0119).
// Decision 0080. Reads through cycle 5, single-expense writes, cycle 4–6 writes, category P&L toggle. verify_jwt is false.
// The signed pass uses the credential row. The signing key has no user identity.

import { edgeWaitUntil } from "../_shared/edge_defer.ts";
import { corsHeadersFor, internalCall } from "../_shared/http.ts";
import { companyHint } from "../_shared/owner.ts";
import { SERVER_INSTRUCTIONS } from "./tools_guide_data.ts";
import { callTool, isWriteTool, READ_TOOL_NAMES, scopeAllows, type ToolDefer, toolsFor } from "./tools.ts";
import { reportLimit } from "./report_limit.ts";
import { buildReport, isBuilt, reportRequest, XLSX } from "./tools_export.ts";
import { signUserJwt, type SigningKey } from "./sign.ts";
import { chargePreAuth, preAuthOverLimit, resetPreAuthGate } from "./preauth.ts";

export { resetPreAuthGate };

const PRODUCTION_ORIGIN = "https://flow-app-dx5.pages.dev";
const PROTOCOL = "2025-06-18";
const MAX_BODY_BYTES = 65_536;

export type FetchLike = (input: string, init?: RequestInit) => Promise<Response>;

export type Deps = {
  env: (name: string) => string | undefined;
  fetch: FetchLike;
  /** Background work after the response (sync_bank). Without it the work runs before the response. */
  waitUntil?: ToolDefer;
  /** The clock the pre-auth gate reads. Injected in tests; defaults to Date.now. */
  now?: () => number;
};


const defaultDeps: Deps = {
  env: (name) => Deno.env.get(name),
  fetch: (input, init) => fetch(input, init),
  waitUntil: edgeWaitUntil(),
  now: () => Date.now(),
};

// The user JWT lives 60 seconds. A call made later than this (the sync_bank
// finish step after a long pull) signs a fresh one.
const RESIGN_AFTER_MS = 30_000;

type Route = "mcp" | "mint" | "revoke" | "restore" | "status" | "report";

function routeOf(url: URL): Route {
  const parts = url.pathname.split("/").filter((part) => part.length > 0);
  const last = parts[parts.length - 1] ?? "";
  if (last === "mint" || last === "revoke" || last === "restore" || last === "status" || last === "report") return last;
  return "mcp";
}

function cfState(req: Request): "present" | "absent" {
  const value = req.headers.get("cf-connecting-ip");
  if (value == null || value.trim() === "") return "absent";
  return "present";
}

function clientIp(req: Request): string | null {
  const value = req.headers.get("cf-connecting-ip");
  if (value == null || value.trim() === "") return null;
  return value.trim();
}

function nowMs(deps: Deps): number {
  return (deps.now ?? Date.now)();
}

function methodNotAllowed(req: Request, route: Route): Response {
  const allow = route === "mcp" ? "POST" : "POST, OPTIONS";
  return jsonResponse(req, { error: "method" }, 405, { allow });
}

function jsonResponse(req: Request, body: unknown, status: number, extra?: HeadersInit): Response {
  const headers = new Headers(extra);
  headers.set("content-type", "application/json");
  headers.set("x-content-type-options", "nosniff");
  headers.set("x-flow-cf-connecting-ip", cfState(req));
  return new Response(JSON.stringify(body), { status, headers });
}

// One JSON-RPC message per event. The notification goes first, then the reply.
function sseResponse(req: Request, messages: unknown[]): Response {
  const headers = new Headers();
  headers.set("content-type", "text/event-stream");
  headers.set("cache-control", "no-store");
  headers.set("x-content-type-options", "nosniff");
  headers.set("x-flow-cf-connecting-ip", cfState(req));
  const text = messages.map((message) => `event: message\ndata: ${JSON.stringify(message)}\n\n`).join("");
  return new Response(text, { status: 200, headers });
}

// The tool list a scope sees, as a short hash. initialize puts it in the session id, so a
// later call from a session that listed an older set can be told to list the tools again.
async function toolsVersion(deps: Deps, scope: string[]): Promise<string> {
  const bytes = new TextEncoder().encode(JSON.stringify(signingKey(deps) ? toolsFor(scope) : []));
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", bytes));
  return Array.from(digest.slice(0, 8), (byte) => byte.toString(16).padStart(2, "0")).join("");
}

const LIST_CHANGED = { jsonrpc: "2.0", method: "notifications/tools/list_changed" };

function emptyResponse(req: Request, status: number, extra?: HeadersInit): Response {
  const headers = new Headers(extra);
  headers.set("x-flow-cf-connecting-ip", cfState(req));
  return new Response(null, { status, headers });
}

function cors(origin: string): HeadersInit {
  return {
    ...corsHeadersFor(origin),
    vary: "Origin",
  };
}

function readJsonKey(raw: string | undefined, field: string): string {
  if (!raw) return "";
  try {
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    const value = parsed[field];
    return typeof value === "string" ? value : "";
  } catch {
    return "";
  }
}

function secretKey(deps: Deps): string {
  return readJsonKey(deps.env("SUPABASE_SECRET_KEYS"), "default");
}

function appOrigins(deps: Deps): Set<string> {
  const raw = deps.env("FLOW_MCP_APP_ORIGINS");
  if (raw == null || raw.trim() === "") return new Set([PRODUCTION_ORIGIN]);
  return new Set(raw.split(",").map((item) => item.trim()).filter((item) => item.length > 0));
}

function publishableKey(deps: Deps): string {
  const fromDictionary = readJsonKey(deps.env("SUPABASE_PUBLISHABLE_KEYS"), "default");
  if (fromDictionary) return fromDictionary;
  return deps.env("SUPABASE_ANON_KEY") ?? "";
}

function signingKey(deps: Deps): SigningKey | null {
  const raw = deps.env("FLOW_MCP_SIGNING_KEY");
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as Partial<SigningKey>;
    if (parsed.kty !== "EC" || parsed.crv !== "P-256") return null;
    if (typeof parsed.kid !== "string" || typeof parsed.d !== "string") return null;
    if (typeof parsed.x !== "string" || typeof parsed.y !== "string") return null;
    return { kty: "EC", crv: "P-256", alg: "ES256", kid: parsed.kid, d: parsed.d, x: parsed.x, y: parsed.y };
  } catch {
    return null;
  }
}

type Pepper = { kid: string; bytes: Uint8Array };

const PEPPER_TOKEN = /^[A-Za-z0-9_-]+$/;

function pepperEntry(value: unknown): Pepper | null {
  if (value == null || typeof value !== "object" || Array.isArray(value)) return null;
  const kid = (value as { kid?: unknown }).kid;
  const secret = (value as { secret?: unknown }).secret;
  if (typeof kid !== "string" || !PEPPER_TOKEN.test(kid) || kid.length > 64) return null;
  if (typeof secret !== "string" || !PEPPER_TOKEN.test(secret) || new TextEncoder().encode(secret).byteLength < 32) {
    return null;
  }
  return { kid, bytes: new TextEncoder().encode(secret) };
}

/** Current pepper first, then previous kids. A rotation keeps old tokens working. */
function peppersOf(raw: string | undefined): Pepper[] | null {
  if (raw == null || raw.trim() === "") return null;
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return null;
  }
  const current = pepperEntry(parsed);
  if (!current) return null;
  const previousRaw = (parsed as { previous?: unknown }).previous;
  const previous = previousRaw == null ? [] : previousRaw;
  if (!Array.isArray(previous)) return null;
  const all = [current];
  const kids = new Set([current.kid]);
  for (const item of previous) {
    const entry = pepperEntry(item);
    if (!entry || kids.has(entry.kid)) return null;
    kids.add(entry.kid);
    all.push(entry);
  }
  return all;
}

function base64url(bytes: Uint8Array): string {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replaceAll("+", "-").replaceAll("/", "_").replaceAll("=", "");
}

export async function hmacSecret(secret: string, pepper: Uint8Array): Promise<string> {
  const raw = new Uint8Array(pepper.byteLength);
  raw.set(pepper);
  const key = await crypto.subtle.importKey(
    "raw",
    raw,
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const signature = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(secret));
  return base64url(new Uint8Array(signature));
}

function mintSecret(): string {
  const bytes = new Uint8Array(32);
  crypto.getRandomValues(bytes);
  return `flow_mcp_${base64url(bytes)}`;
}

/** FLOW-877: a PostgREST call, with the service key or the caller's token. */
const RPC_TIMEOUT_MS = 60_000;

async function rpc(deps: Deps, name: string, body: Record<string, unknown>): Promise<{ status: number; json: unknown }> {
  const url = deps.env("SUPABASE_URL") ?? "";
  const key = secretKey(deps);
  const response = await deps.fetch(`${url}/rest/v1/rpc/${name}`, {
    method: "POST",
    headers: {
      apikey: key,
      authorization: `Bearer ${key}`,
      "content-type": "application/json",
    },
    body: JSON.stringify(body),
    ...internalCall(RPC_TIMEOUT_MS),
  });
  const text = await response.text();
  let json: unknown = null;
  if (text) {
    try {
      json = JSON.parse(text);
    } catch {
      json = { message: "The write was refused." };
    }
  }
  return { status: response.status, json };
}

async function invokeFunction(
  deps: Deps,
  jwt: string,
  fn: string,
  body: Record<string, unknown>,
): Promise<{ status: number; json: unknown }> {
  const url = deps.env("SUPABASE_URL") ?? "";
  const key = publishableKey(deps);
  try {
    const response = await deps.fetch(`${url}/functions/v1/${fn}`, {
      method: "POST",
      headers: {
        apikey: key,
        authorization: `Bearer ${jwt}`,
        "content-type": "application/json",
      },
      body: JSON.stringify(body),
      ...internalCall(120_000),
    });
    const text = await response.text();
    let json: unknown = null;
    if (text) {
      try {
        json = JSON.parse(text);
      } catch {
        json = null;
      }
    }
    return { status: response.status, json };
  } catch {
    return { status: 504, json: null };
  }
}

async function userRpc(deps: Deps, jwt: string, name: string, body: Record<string, unknown>, company: string | null = null): Promise<{ status: number; json: unknown }> {
  const url = deps.env("SUPABASE_URL") ?? "";
  const key = publishableKey(deps);
  const response = await deps.fetch(`${url}/rest/v1/rpc/${name}`, {
    method: "POST",
    headers: {
      apikey: key,
      authorization: `Bearer ${jwt}`,
      "content-type": "application/json",
      ...(company == null ? {} : { "x-flow-company": company }),
    },
    body: JSON.stringify(body),
    ...internalCall(RPC_TIMEOUT_MS),
  });
  const text = await response.text();
  let json: unknown = null;
  if (text) {
    try {
      json = JSON.parse(text);
    } catch {
      json = null;
    }
  }
  return { status: response.status, json };
}

/** A file name for filename*: encodeURIComponent, plus the five marks RFC 5987 does not allow bare. */
function rfc5987(name: string): string {
  return encodeURIComponent(name).replace(/['()*!]/g, (char) => `%${char.charCodeAt(0).toString(16).toUpperCase()}`);
}

/**
 * FLOW-162: the app's share button. The signed-in user's own session reads the reports (the company the
 * app shows rides in x-flow-company, as on every app call) and gets export_report's file back as the body.
 */
async function handleReport(req: Request, deps: Deps): Promise<Response> {
  const text = await cappedText(req);
  if (text === "too_large") return jsonResponse(req, { error: "validation" }, 400);
  let args: unknown = {};
  try {
    args = text === "" ? {} : JSON.parse(text);
  } catch {
    return jsonResponse(req, { error: "validation" }, 400);
  }
  if (args == null || typeof args !== "object" || Array.isArray(args)) return jsonResponse(req, { error: "validation" }, 400);
  const request = reportRequest(args as Record<string, unknown>);
  const refused = (result: { structuredContent: unknown }) => {
    const error = (result.structuredContent as { error?: { code?: string; message?: string } }).error;
    const code = error?.code ?? "refused";
    return jsonResponse(req, { error: code, message: error?.message ?? code }, code === "validation" ? 400 : code === "not_found" ? 404 : 502);
  };
  if (!("kind" in request)) return refused(request);
  const jwt = bearer(req);
  const hint = companyHint(req);
  const built = await buildReport(request, (name, body) => userRpc(deps, jwt, name, body, hint), new Date(nowMs(deps)));
  if (!isBuilt(built)) return refused(built);
  const headers = new Headers();
  // FLOW-993: supabase-js reads a body as a Blob only for octet-stream and PDF (anything else as text, which
  // breaks a binary file), so the workbook travels as octet-stream; its name says what it is.
  headers.set("content-type", built.mimeType === XLSX ? "application/octet-stream" : built.mimeType);
  headers.set("content-disposition", `attachment; filename="report.${request.format}"; filename*=UTF-8''${rfc5987(built.name)}`);
  headers.set("access-control-expose-headers", "content-disposition");
  headers.set("cache-control", "no-store");
  headers.set("x-content-type-options", "nosniff");
  headers.set("x-flow-cf-connecting-ip", cfState(req));
  return new Response(new Uint8Array(built.bytes), { status: 200, headers });
}

async function getUserId(deps: Deps, jwt: string): Promise<string | null> {
  const url = deps.env("SUPABASE_URL") ?? "";
  const key = publishableKey(deps);
  if (!url || !key || !jwt) return null;
  const response = await deps.fetch(`${url}/auth/v1/user`, {
    method: "GET",
    headers: { apikey: key, authorization: `Bearer ${jwt}` },
    ...internalCall(10_000),
  });
  if (!response.ok) return null;
  let body: unknown;
  try {
    body = await response.json();
  } catch {
    return null;
  }
  if (body == null || typeof body !== "object" || Array.isArray(body)) return null;
  const id = (body as { id?: unknown }).id;
  return typeof id === "string" && id.length > 0 ? id : null;
}

function bearer(req: Request): string {
  const header = req.headers.get("authorization") ?? "";
  const match = /^Bearer\s+(\S+)$/i.exec(header);
  return match?.[1] ?? "";
}

function appOrigin(req: Request, deps: Deps): string | null {
  const origin = req.headers.get("origin");
  if (origin == null) return null;
  return appOrigins(deps).has(origin) ? origin : null;
}

async function noteFailure(deps: Deps, req: Request): Promise<{ throttled: boolean; retry: number }> {
  const address = clientIp(req);
  if (!address) return { throttled: false, retry: 0 };
  const result = await rpc(deps, "note_auth_failure", { p_address: address });
  const body = result.json as { throttled?: unknown; retry_after_seconds?: unknown } | null;
  return {
    throttled: body?.throttled === true,
    retry: typeof body?.retry_after_seconds === "number" ? body.retry_after_seconds : 1,
  };
}

function unauthorized(req: Request, throttled: { throttled: boolean; retry: number }): Response {
  if (throttled.throttled) {
    return jsonResponse(req, { error: "rate_limited", retry_after_seconds: throttled.retry }, 429, {
      "retry-after": String(throttled.retry),
    });
  }
  return jsonResponse(req, { error: "unauthorized" }, 401);
}

function scopeList(choice: unknown): string[] | null {
  if (choice == null || choice === "read_write") return ["read", "write"];
  if (choice === "read") return ["read"];
  return null;
}

function declaredLength(req: Request): number | null {
  const raw = req.headers.get("content-length");
  if (raw == null || !/^\d+$/.test(raw.trim())) return null;
  const size = Number(raw);
  return Number.isSafeInteger(size) ? size : null;
}

/** Read at most MAX_BODY_BYTES. A larger body is refused and the rest is not kept. */
async function cappedText(req: Request): Promise<string | "too_large"> {
  const declared = declaredLength(req);
  if (declared != null && declared > MAX_BODY_BYTES) return "too_large";
  if (req.body == null) return "";
  const reader = req.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  while (true) {
    const next = await reader.read();
    if (next.done) break;
    const value = next.value;
    if (value == null || value.byteLength === 0) continue;
    total += value.byteLength;
    if (total > MAX_BODY_BYTES) {
      await reader.cancel();
      return "too_large";
    }
    chunks.push(value);
  }
  const bytes = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return new TextDecoder().decode(bytes);
}

async function readBody(req: Request): Promise<Record<string, unknown> | null | "too_large"> {
  const text = await cappedText(req);
  if (text === "too_large") return "too_large";
  if (!text) return {};
  try {
    const parsed = JSON.parse(text) as unknown;
    if (Array.isArray(parsed) || parsed == null || typeof parsed !== "object") return null;
    return parsed as Record<string, unknown>;
  } catch {
    return null;
  }
}

const KEY_CLIENTS = new Set(["claude-code", "claude-ai", "chatgpt", "other"]);
const KEY_NAME_MAX = 60;

/** The key's name (FLOW-939): trimmed, at most 60 characters. Missing or blank is null; anything else is invalid. */
function keyName(value: unknown): string | null | undefined {
  if (value == null) return null;
  if (typeof value !== "string") return undefined;
  const clean = value.trim();
  if (clean === "") return null;
  return [...clean].length > KEY_NAME_MAX ? undefined : clean;
}

/** The assistant the key is for, or null. An unknown value is invalid. */
function keyClient(value: unknown): string | null | undefined {
  if (value == null) return null;
  return typeof value === "string" && KEY_CLIENTS.has(value) ? value : undefined;
}

async function handleMint(req: Request, deps: Deps, userId: string): Promise<Response> {
  const body = await readBody(req);
  if (body === "too_large" || body == null) return jsonResponse(req, { error: "validation" }, 400);
  const scope = scopeList(body.scope);
  if (!scope) return jsonResponse(req, { error: "validation" }, 400);
  const name = keyName(body.name);
  const client = keyClient(body.client);
  if (name === undefined || client === undefined) return jsonResponse(req, { error: "validation" }, 400);
  const peppers = peppersOf(deps.env("FLOW_MCP_PEPPER"));
  const pepper = peppers?.[0];
  if (!pepper) return jsonResponse(req, { error: "server is missing a secret" }, 500);
  const secret = mintSecret();
  const tokenHash = await hmacSecret(secret, pepper.bytes);
  const expires = new Date(Date.now() + 90 * 24 * 60 * 60 * 1000).toISOString();
  // FLOW-601: the key is for the company the app shows (x-flow-company), when the user owns it.
  const hint = companyHint(req);
  const stored = await rpc(deps, "store_mcp_credential", {
    p_user: userId,
    p_token_hash: tokenHash,
    p_scope: scope,
    p_pepper_kid: pepper.kid,
    p_expires_at: expires,
    ...(hint ? { p_hint: hint } : {}),
    ...(name != null ? { p_name: name } : {}),
    ...(client != null ? { p_client: client } : {}),
  });
  if (stored.status >= 400) {
    const message = (stored.json as { message?: unknown } | null)?.message;
    if (message === "no company") return jsonResponse(req, { error: "no company" }, 400);
    if (message === "too many keys") return jsonResponse(req, { error: "too_many" }, 409);
    return jsonResponse(req, { error: "could not store the credential" }, 500);
  }
  return jsonResponse(req, { id: stored.json, secret, scope, expires_at: expires, name, client }, 200);
}

/** Revoke one key, or (restore) undo that revoke within the server's window. Other keys are untouched. */
async function handleKeyChange(req: Request, deps: Deps, userId: string, route: "revoke" | "restore"): Promise<Response> {
  const body = await readBody(req);
  if (body === "too_large") return jsonResponse(req, { error: "validation" }, 400);
  const id = body && typeof body.id === "string" ? body.id : "";
  if (!/^[0-9a-f-]{36}$/i.test(id)) return jsonResponse(req, { error: "validation" }, 400);
  const name = route === "revoke" ? "revoke_mcp_credential" : "restore_mcp_credential";
  const result = await rpc(deps, name, { p_user: userId, p_id: id });
  const payload = result.json as { ok?: unknown; error?: unknown } | null;
  if (payload?.error === "too_many") return jsonResponse(req, { error: "too_many" }, 409);
  if (payload?.error === "not_found" || payload?.ok === false) {
    return jsonResponse(req, { error: "not_found" }, 404);
  }
  if (result.status >= 400) return jsonResponse(req, { error: `could not ${route} the credential` }, 500);
  return jsonResponse(req, { ok: true }, 200);
}

async function handleStatus(deps: Deps, req: Request, userId: string): Promise<Response> {
  // FLOW-939: the keys for the company the app shows, the same company a new key is made for.
  const hint = companyHint(req);
  const result = await rpc(deps, "mcp_credential_status", { p_user: userId, ...(hint ? { p_hint: hint } : {}) });
  if (result.status >= 400) return jsonResponse(req, { error: "could not read the credential" }, 500);
  return jsonResponse(req, result.json, 200);
}

async function handleMcp(req: Request, deps: Deps): Promise<Response> {
  // Cheap in-memory flood gate before any DB call. Over the window's limit for
  // this IP (or the no-IP bucket) returns the throttled 429 without touching
  // lookup_mcp_credential or note_auth_failure.
  const gate = preAuthOverLimit(clientIp(req), nowMs(deps));
  if (gate.over) return unauthorized(req, { throttled: true, retry: gate.retry });
  const token = bearer(req);
  if (!token.startsWith("flow_mcp_")) {
    chargePreAuth(clientIp(req), nowMs(deps));
    return unauthorized(req, await noteFailure(deps, req));
  }
  const peppers = peppersOf(deps.env("FLOW_MCP_PEPPER"));
  if (!peppers) return jsonResponse(req, { error: "server is missing a secret" }, 500);
  let row: {
    found?: unknown;
    id?: unknown;
    user_id?: unknown;
    company_id?: unknown;
    scope?: unknown;
    expires_at?: unknown;
    revoked_at?: unknown;
  } | null = null;
  for (const pepper of peppers) {
    const tokenHash = await hmacSecret(token, pepper.bytes);
    const found = await rpc(deps, "lookup_mcp_credential", {
      p_token_hash: tokenHash,
      p_pepper_kid: pepper.kid,
    });
    if (found.status >= 400) return jsonResponse(req, { error: "could not read the credential" }, 500);
    const candidate = found.json as {
      found?: unknown;
      id?: unknown;
      user_id?: unknown;
      company_id?: unknown;
      scope?: unknown;
      expires_at?: unknown;
      revoked_at?: unknown;
    } | null;
    if (candidate?.found === true) {
      row = candidate;
      break;
    }
  }
  const expired = typeof row?.expires_at === "string" && Date.parse(row.expires_at) <= Date.now();
  if (row?.found !== true || row.revoked_at != null || expired || typeof row.id !== "string") {
    chargePreAuth(clientIp(req), nowMs(deps));
    return unauthorized(req, await noteFailure(deps, req));
  }
  // The size cap is the header and the capped read. An over-cap request is
  // refused before the rate limit. The tool name is in the body, so the
  // bucket is chosen from that capped text, and the limit runs before the
  // call is signed or handled.
  const declared = declaredLength(req);
  if (declared != null && declared > MAX_BODY_BYTES) {
    return jsonResponse(req, { error: "validation" }, 400);
  }
  const text = await cappedText(req);
  if (text === "too_large") return jsonResponse(req, { error: "validation" }, 400);
  let body: Record<string, unknown> | null = {};
  if (text) {
    try {
      const parsed = JSON.parse(text) as unknown;
      if (Array.isArray(parsed) || parsed == null || typeof parsed !== "object") body = null;
      else body = parsed as Record<string, unknown>;
    } catch {
      body = null;
    }
  }
  const method = body && typeof body.method === "string" ? body.method : "";
  const params = body?.params;
  const record = params != null && typeof params === "object" && !Array.isArray(params)
    ? params as Record<string, unknown>
    : null;
  const toolName = method === "tools/call" && typeof record?.name === "string" ? record.name : "";
  const limited = await rpc(deps, "bump_mcp_rate", {
    p_token: row.id,
    p_user: row.user_id,
    p_kind: isWriteTool(toolName) ? "write" : "read",
  });
  const limit = limited.json as { allowed?: unknown; retry_after_seconds?: unknown } | null;
  if (limited.status >= 400 || typeof limit?.allowed !== "boolean") {
    return jsonResponse(req, { error: "unavailable" }, 503);
  }
  if (limit.allowed !== true) {
    const retry = typeof limit.retry_after_seconds === "number" ? limit.retry_after_seconds : 1;
    return jsonResponse(req, { error: "rate_limited", retry_after_seconds: retry }, 429, {
      "retry-after": String(retry),
    });
  }
  await rpc(deps, "touch_mcp_credential", { p_id: row.id });

  const version = req.headers.get("mcp-protocol-version");
  if (version != null && version !== PROTOCOL) {
    return jsonResponse(req, { error: "unsupported protocol" }, 400);
  }
  if (body == null) return jsonResponse(req, { error: "one message per request" }, 400);
  if (method.startsWith("notifications/")) return emptyResponse(req, 202);
  const id = "id" in body ? body.id : null;
  const scope = Array.isArray(row.scope) ? row.scope.filter((item): item is string => typeof item === "string") : [];
  if (method === "initialize") {
    return jsonResponse(req, {
      jsonrpc: "2.0",
      id,
      result: {
        protocolVersion: PROTOCOL,
        capabilities: { tools: { listChanged: true } },
        serverInfo: { name: "flow-mcp", version: "0.1.0" },
        instructions: SERVER_INSTRUCTIONS,
      },
    }, 200, { "mcp-session-id": `${crypto.randomUUID()}.${await toolsVersion(deps, scope)}` });
  }
  if (method === "ping") return jsonResponse(req, { jsonrpc: "2.0", id, result: {} }, 200);
  if (method === "tools/list") {
    const tools = signingKey(deps) ? toolsFor(scope) : [];
    return jsonResponse(req, { jsonrpc: "2.0", id, result: { tools } }, 200);
  }
  if (method === "tools/call") {
    const name = toolName;
    // A session that listed the tools before a deploy changed them gets list_changed first,
    // when it accepts a stream. Sessions without an id (or a stream) get plain JSON.
    const session = req.headers.get("mcp-session-id");
    const stale = session != null &&
      (req.headers.get("accept") ?? "").includes("text/event-stream") &&
      session.slice(session.lastIndexOf(".") + 1) !== await toolsVersion(deps, scope);
    const reply = (message: unknown) =>
      stale ? sseResponse(req, [LIST_CHANGED, message]) : jsonResponse(req, message, 200);
    const toolError = (code: string, message: string) => {
      const structured = { ok: false, error: { code, message } };
      return reply({
        jsonrpc: "2.0",
        id,
        result: {
          content: [{ type: "text", text: JSON.stringify(structured) }],
          structuredContent: structured,
          isError: true,
        },
      });
    };
    const knownRead = (READ_TOOL_NAMES as readonly string[]).includes(name);
    if ((isWriteTool(name) || knownRead) && !scopeAllows(name, scope)) {
      return toolError("forbidden", "forbidden");
    }
    // FLOW-166: a report file counts against the user's file limit too, as on the app's route.
    if (name === "export_report") {
      const limit = await reportLimit((fn, body) => rpc(deps, fn, body), typeof row.user_id === "string" ? row.user_id : "");
      if (limit === "unavailable") return toolError("unavailable", "unavailable");
      if (limit !== "allowed") return toolError("rate_limited", `10 report files a minute; try again in ${String(limit.retry)} s`);
    }
    const key = signingKey(deps);
    if (!key) return toolError("unavailable", "unavailable");
    const userId = typeof row.user_id === "string" ? row.user_id : "";
    const companyId = typeof row.company_id === "string" ? row.company_id : "";
    if (!userId || !companyId) return jsonResponse(req, { error: "unavailable" }, 503);
    const mcpTid = row.id;
    const sign = () =>
      signUserJwt(key, {
        issuer: `${deps.env("SUPABASE_URL") ?? ""}/auth/v1`,
        sub: userId,
        companyId,
        scope,
        mcpTid,
        jti: crypto.randomUUID(),
        now: Math.floor(Date.now() / 1000),
      });
    let signed = await sign();
    let signedAt = Date.now();
    const currentJwt = async () => {
      if (Date.now() - signedAt > RESIGN_AFTER_MS) {
        signed = await sign();
        signedAt = Date.now();
      }
      return signed;
    };
    const result = await callTool(
      name,
      record?.arguments,
      scope,
      async (rpcName, rpcBody) => userRpc(deps, await currentJwt(), rpcName, rpcBody),
      async (fn, fnBody) => invokeFunction(deps, await currentJwt(), fn, fnBody),
      deps.waitUntil,
    );
    const text = JSON.stringify(result.structuredContent);
    // A file (export_report) rides as an embedded resource after the text.
    const files = (result.files ?? []).map((file) => ({
      type: "resource",
      resource: { uri: `flow://reports/${encodeURIComponent(file.name)}`, mimeType: file.mimeType, blob: file.base64 },
    }));
    return reply({
      jsonrpc: "2.0",
      id,
      result: {
        content: [{ type: "text", text }, ...files],
        structuredContent: result.structuredContent,
        isError: result.isError,
      },
    });
  }
  return jsonResponse(req, { jsonrpc: "2.0", id, error: { code: -32601, message: "Method not found" } }, 200);
}

export async function handle(req: Request, deps: Deps = defaultDeps): Promise<Response> {
  const url = new URL(req.url);
  const route = routeOf(url);
  if (req.method === "GET") return finish(route, methodNotAllowed(req, route));
  if (req.method === "OPTIONS") {
    if (route === "mcp") return methodNotAllowed(req, route);
    const origin = appOrigin(req, deps);
    if (!origin) return jsonResponse(req, { error: "origin" }, 403);
    return finish(route, emptyResponse(req, 204, cors(origin)));
  }
  if (req.method !== "POST") return finish(route, methodNotAllowed(req, route));

  if (route === "mcp") {
    if (req.headers.get("origin") != null) return jsonResponse(req, { error: "origin" }, 403);
    return handleMcp(req, deps);
  }

  const origin = appOrigin(req, deps);
  if (!origin) return jsonResponse(req, { error: "origin" }, 403);
  const userId = await getUserId(deps, bearer(req));
  if (!userId) return finish(route, jsonResponse(req, { error: "unauthorized" }, 401, cors(origin)));
  if (route === "mint") {
    const response = await handleMint(req, deps, userId);
    return finish(route, withCors(response, origin));
  }
  if (route === "revoke" || route === "restore") {
    const response = await handleKeyChange(req, deps, userId, route);
    return withCors(response, origin);
  }
  if (route === "report") {
    // FLOW-166: a file costs a render; a user gets 10 a minute, counted before any read.
    const limit = await reportLimit((name, body) => rpc(deps, name, body), userId);
    if (limit === "unavailable") return withCors(jsonResponse(req, { error: "unavailable" }, 503), origin);
    if (limit !== "allowed") {
      const headers = { "retry-after": String(limit.retry), "access-control-expose-headers": "retry-after" };
      return withCors(jsonResponse(req, { error: "rate_limited", retry_after_seconds: limit.retry }, 429, headers), origin);
    }
    return withCors(await handleReport(req, deps), origin);
  }
  const response = await handleStatus(deps, req, userId);
  return withCors(response, origin);
}

function withCors(response: Response, origin: string): Response {
  const headers = new Headers(response.headers);
  for (const [key, value] of Object.entries(cors(origin))) headers.set(key, value);
  return new Response(response.body, { status: response.status, headers });
}

function finish(route: Route, response: Response): Response {
  if (route !== "mint") return response;
  const headers = new Headers(response.headers);
  headers.set("cache-control", "no-store");
  return new Response(response.body, { status: response.status, headers });
}

