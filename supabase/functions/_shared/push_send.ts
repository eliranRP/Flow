// FLOW-502: the push-send function. Three crons call it with a kind, each only when someone is due:
// flow-push-evening at 20:00 Israel time (owners with open review lines, once a day),
// flow-push-new every 5 minutes (new bank lines since the last push), and
// flow-push-weekly on Sunday at 08:00 (the week's new lines and what waits for review).
// Every count in a message comes from SQL, and no message names an amount (the owner's pick, FLOW-502).
// FLOW-516: kind "test" is the app's own call, with the user's JWT and no cron secret: it sends
// one test push to the caller's own devices, at most 5 an hour (claim_push_test, decision 0201).
// Nothing here changes the books.

import { empty, internalCall, json } from "./http.ts";
import { serviceRoleKey, tagCallerKind } from "./jev_tag.ts";
import { sendPush, type PushOutcome, type PushTarget, type VapidKeys } from "./webpush.ts";
import { PushClaims } from "./push_claim.ts";

export interface PushSendDeps {
  fetch: typeof fetch;
  env: (name: string) => string;
  now?: () => Date;
}

export interface EveningTarget extends PushTarget {
  user_id: string;
  waiting: number;
}

/** A new-lines or weekly target, claimed by push_claim_targets. */
export interface CountTarget extends PushTarget {
  user_id: string;
  fresh: number;
  waiting: number;
  /** The claim push_release_claims gives back (FLOW-1168); missing before that migration. */
  claim?: Record<string, unknown>;
}

export type PushKind = "evening" | "new" | "weekly" | "test";

export interface PushReport {
  users: number;
  sent: number;
  gone: number;
  failed: number;
}

/** The evening reminder, in the shape the app's service worker reads (title, body, url, tag). */
export function eveningMessage(waiting: number): { title: string; body: string; url: string; tag: string } {
  const body = waiting === 1 ? "תנועה אחת מחכה לאישור" : `${waiting} תנועות מחכות לאישור`;
  return { title: "תזכורת ערב", body, url: "/review", tag: "evening-reminder" };
}

/** The תנועה חדשה push: how many lines came in. Opens the review list when something waits. */
export function newLinesMessage(fresh: number, waiting: number): { title: string; body: string; url: string; tag: string } {
  return fresh === 1
    ? { title: "תנועה חדשה", body: "נכנסה תנועה חדשה", url: waiting > 0 ? "/review" : "/", tag: "new-lines" }
    : { title: "תנועות חדשות", body: `נכנסו ${fresh} תנועות חדשות`, url: waiting > 0 ? "/review" : "/", tag: "new-lines" };
}

/** The Sunday (YYYY-MM-DD, Israel time) of the week that ended before `now`'s week began. */
export function lastWeekStart(now: Date): string {
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Jerusalem", year: "numeric", month: "2-digit", day: "2-digit" }).format(now);
  const day = new Date(`${today}T00:00:00Z`);
  day.setUTCDate(day.getUTCDate() - day.getUTCDay() - 7);
  return day.toISOString().slice(0, 10);
}

/**
 * The סיכום שבועי push: the week's new lines and what waits for review. FLOW-517: it opens Home
 * with the summary sheet of the week that just ended (`/?week=<its Sunday>`), so an old push still
 * opens the week it was about.
 */
export function weeklyMessage(fresh: number, waiting: number, weekStart: string): { title: string; body: string; url: string; tag: string } {
  const lines = fresh === 0 ? "לא נכנסו תנועות השבוע" : fresh === 1 ? "תנועה אחת נכנסה השבוע" : `${fresh} תנועות נכנסו השבוע`;
  const review = waiting === 0 ? "הכול מאושר" : waiting === 1 ? "אחת מחכה לאישור" : `${waiting} מחכות לאישור`;
  return { title: "סיכום שבועי", body: `${lines} · ${review}`, url: `/?week=${weekStart}`, tag: "weekly-summary" };
}

/** FLOW-516: the test push. It opens Settings → התראות. */
export function testMessage(): { title: string; body: string; url: string; tag: string } {
  return { title: "התראת בדיקה", body: "כך ייראו ההתראות מ־Flow", url: "/settings/notifications", tag: "test-push" };
}

export function readVapid(env: (name: string) => string): VapidKeys | null {
  const keys = {
    publicKey: env("VAPID_PUBLIC_KEY").trim(),
    privateKey: env("VAPID_PRIVATE_KEY").trim(),
    subject: env("VAPID_SUBJECT").trim(),
  };
  if (!keys.publicKey || !keys.privateKey || !/^(mailto:|https:\/\/)/.test(keys.subject)) return null;
  return keys;
}

function parseTargets(data: unknown): EveningTarget[] {
  if (!Array.isArray(data)) throw new Error("push_targets");
  return data.flatMap((row) => {
    if (!row || typeof row !== "object") return [];
    const item = row as Record<string, unknown>;
    if (
      typeof item.user_id !== "string" || typeof item.endpoint !== "string" ||
      typeof item.p256dh !== "string" || typeof item.auth !== "string" ||
      typeof item.waiting !== "number" || !Number.isInteger(item.waiting) || item.waiting < 1
    ) return [];
    return [{
      user_id: item.user_id,
      endpoint: item.endpoint,
      p256dh: item.p256dh,
      auth: item.auth,
      waiting: item.waiting,
    }];
  });
}

function parseCountTargets(data: unknown): CountTarget[] {
  if (!Array.isArray(data)) throw new Error("push_targets");
  const count = (value: unknown): value is number => typeof value === "number" && Number.isInteger(value) && value >= 0;
  return data.flatMap((row) => {
    if (!row || typeof row !== "object") return [];
    const item = row as Record<string, unknown>;
    if (
      typeof item.user_id !== "string" || typeof item.endpoint !== "string" ||
      typeof item.p256dh !== "string" || typeof item.auth !== "string" ||
      !count(item.fresh) || !count(item.waiting) || item.fresh + item.waiting === 0
    ) return [];
    const claim = item.claim && typeof item.claim === "object" && !Array.isArray(item.claim)
      ? item.claim as Record<string, unknown>
      : undefined;
    return [{
      user_id: item.user_id,
      endpoint: item.endpoint,
      p256dh: item.p256dh,
      auth: item.auth,
      fresh: item.fresh,
      waiting: item.waiting,
      ...(claim ? { claim } : {}),
    }];
  });
}

/** The kind in the cron's body. No body or no kind is the evening reminder, as before. */
async function readKind(req: Request): Promise<PushKind | null> {
  const text = await req.text().catch(() => "");
  if (text.trim() === "") return "evening";
  try {
    const body = JSON.parse(text) as unknown;
    const kind = body && typeof body === "object" ? (body as Record<string, unknown>).kind : undefined;
    if (kind === undefined) return "evening";
    return kind === "evening" || kind === "new" || kind === "weekly" || kind === "test" ? kind : null;
  } catch {
    return null;
  }
}

/** Sends at once, at most this many. Each send has its own timeout (webpush.ts). */
export const PUSH_CONCURRENCY = 8;
/**
 * No new send starts after this, so the results are recorded inside the function's time limit.
 * This plus one send's timeout (10s in webpush.ts) must stay well under that limit.
 */
export const PUSH_BUDGET_MS = 90_000;

/**
 * Sends to every device of each due user; a user counts as reminded when one device took it.
 * A send not started before the budget runs out is left for the next day, and counted as failed.
 * A device that refused it counts as failed too. `claims` hears every outcome (FLOW-1168).
 */
export async function remindEvening<T extends PushTarget & { user_id: string }>(
  targets: readonly T[],
  send: (target: T) => Promise<PushOutcome>,
  options: { now?: () => number; budgetMs?: number; concurrency?: number; claims?: PushClaims } = {},
): Promise<{ report: PushReport; reminded: string[]; gone: string[] }> {
  const now = options.now ?? Date.now;
  const deadline = now() + (options.budgetMs ?? PUSH_BUDGET_MS);
  const report: PushReport = { users: new Set(targets.map((target) => target.user_id)).size, sent: 0, gone: 0, failed: 0 };
  const reminded = new Set<string>();
  const gone: string[] = [];
  let next = 0;
  const worker = async () => {
    while (next < targets.length) {
      const target = targets[next];
      next += 1;
      if (!target) continue;
      const outcome = now() < deadline ? await send(target) : "failed";
      report[outcome === "refused" ? "failed" : outcome] += 1;
      options.claims?.note(target.user_id, outcome);
      if (outcome === "sent") reminded.add(target.user_id);
      if (outcome === "gone") gone.push(target.endpoint);
    }
  };
  const lanes = Math.max(1, Math.min(options.concurrency ?? PUSH_CONCURRENCY, targets.length));
  await Promise.all(Array.from({ length: lanes }, worker));
  return { report, reminded: [...reminded].sort(), gone: gone.sort() };
}

/** FLOW-877: a PostgREST call of push-send, with the service key or the caller's token. */
const PUSH_RPC_TIMEOUT_MS = 30_000;

async function rpc(deps: PushSendDeps, url: string, key: string, name: string, args: unknown): Promise<unknown> {
  const response = await deps.fetch(`${url.replace(/\/+$/, "")}/rest/v1/rpc/${name}`, {
    method: "POST",
    headers: { apikey: key, authorization: `Bearer ${key}`, "content-type": "application/json" },
    body: JSON.stringify(args),
    ...internalCall(PUSH_RPC_TIMEOUT_MS),
  });
  if (!response.ok) {
    await response.body?.cancel();
    throw new Error(`push_rpc_${name}_${String(response.status)}`);
  }
  const text = await response.text();
  return text === "" ? null : JSON.parse(text);
}

/** The caller's claim on one test push, made with their own JWT, so the database names the user. */
export async function claimTestPush(
  deps: PushSendDeps,
  url: string,
  anonKey: string,
  authorization: string,
): Promise<{ userId: string; devices: number; claim: number | null } | "unauthorized" | "limit"> {
  const response = await deps.fetch(`${url.replace(/\/+$/, "")}/rest/v1/rpc/claim_push_test`, {
    method: "POST",
    headers: { apikey: anonKey, authorization, "content-type": "application/json" },
    body: "{}",
    ...internalCall(PUSH_RPC_TIMEOUT_MS),
  });
  if (response.status === 401 || response.status === 403) {
    await response.body?.cancel();
    return "unauthorized";
  }
  const body = await response.json().catch(() => null) as Record<string, unknown> | null;
  if (!response.ok) {
    if (body?.message === "push_test_limit") return "limit";
    throw new Error(`push_rpc_claim_push_test_${String(response.status)}`);
  }
  const userId = body?.user_id;
  const devices = body?.devices;
  if (typeof userId !== "string" || typeof devices !== "number" || !Number.isInteger(devices) || devices < 0) {
    throw new Error("push_rpc_claim_push_test_shape");
  }
  // The claim's row (FLOW-1168), to give it back; missing before that migration.
  const claim = typeof body?.claim === "number" && Number.isSafeInteger(body.claim) ? body.claim : null;
  return { userId, devices, claim };
}

/**
 * FLOW-1168: gives claims back, and answers what the database said (null when the call failed).
 * Never throws: a claim that is not given back stays spent, as before (and before the migration,
 * when the functions do not exist yet).
 */
async function giveBack(deps: PushSendDeps, url: string, key: string, name: string, args: unknown, label: string): Promise<unknown> {
  try {
    return await rpc(deps, url, key, name, args);
  } catch (error) {
    console.error(`push-send ${label} release error=${error instanceof Error ? error.message : "unknown"}`);
    return null;
  }
}

function parseTestTargets(data: unknown, userId: string): (PushTarget & { user_id: string })[] {
  if (!Array.isArray(data)) throw new Error("push_targets");
  return data.flatMap((row) => {
    if (!row || typeof row !== "object") return [];
    const item = row as Record<string, unknown>;
    // Only the claimed user's devices, whatever the read returns.
    if (item.user_id !== userId || typeof item.endpoint !== "string" || typeof item.p256dh !== "string" || typeof item.auth !== "string") return [];
    return [{ user_id: userId, endpoint: item.endpoint, p256dh: item.p256dh, auth: item.auth }];
  });
}

/** FLOW-516: one test push to the caller's own devices. The user's JWT is the only way in. */
async function handleTestPush(req: Request, deps: PushSendDeps, serviceKey: string): Promise<Response> {
  const authorization = req.headers.get("authorization") ?? "";
  const bearer = authorization.replace(/^Bearer\s+/i, "").trim();
  // A user's own call: the cron secret or the service key never sends a test push.
  if (bearer === "" || bearer === serviceKey.trim() || (req.headers.get("x-flow-cron") ?? "") !== "") {
    return json({ error: "unauthorized" }, 401);
  }
  const supabaseUrl = deps.env("SUPABASE_URL");
  const anonKey = deps.env("SUPABASE_ANON_KEY");
  if (supabaseUrl.trim() === "" || serviceKey.trim() === "" || anonKey.trim() === "") return json({ error: "missing_key" }, 500);
  const vapid = readVapid(deps.env);
  if (!vapid) return json({ error: "missing_vapid" }, 500);
  const now = deps.now ?? (() => new Date());
  try {
    const claim = await claimTestPush(deps, supabaseUrl, anonKey, `Bearer ${bearer}`);
    if (claim === "unauthorized") return json({ error: "unauthorized" }, 401);
    if (claim === "limit") return json({ error: "push_test_limit" }, 429);
    // FLOW-1168, FLOW-1174: a test push that posted nothing (no device), or that no device took
    // while one failed in a way a retry can pass, does not spend one of the five an hour. Devices
    // that all refused it or are gone keep the claim, so the five still bound the posts.
    const claims = new PushClaims([claim.userId]);
    let posted = false;
    let targets: (PushTarget & { user_id: string })[] = [];
    let report: PushReport = { users: 0, sent: 0, gone: 0, failed: 0 };
    let gone: string[] = [];
    try {
      if (claim.devices > 0) {
        targets = parseTestTargets(await rpc(deps, supabaseUrl, serviceKey, "push_test_targets", { p_user: claim.userId }), claim.userId);
        posted = targets.length > 0;
        ({ report, gone } = await remindEvening(
          targets,
          (target) => sendPush(deps.fetch, target, testMessage(), vapid, now(), 10 * 60),
          { claims },
        ));
      }
    } finally {
      const giveItBack = posted ? claims.end().released.includes(claim.userId) : report.sent === 0;
      if (giveItBack && claim.claim !== null) {
        await giveBack(deps, supabaseUrl, serviceKey, "release_push_test", { p_user: claim.userId, p_claim: claim.claim }, "test");
      }
    }
    if (claim.devices === 0) return json({ devices: 0, sent: 0, gone: 0, failed: 0 });
    if (gone.length > 0) await rpc(deps, supabaseUrl, serviceKey, "note_push_results", { p_reminded: [], p_gone: gone });
    console.info(`push-send test devices=${String(targets.length)} sent=${String(report.sent)} gone=${String(report.gone)} failed=${String(report.failed)}`);
    return json({ devices: targets.length, sent: report.sent, gone: report.gone, failed: report.failed });
  } catch (error) {
    console.error(`push-send test error=${error instanceof Error ? error.message : "unknown"}`);
    return json({ error: "push_failed" }, 500);
  }
}

export async function handlePushSend(req: Request, deps: PushSendDeps): Promise<Response> {
  if (req.method === "OPTIONS") return empty();
  if (req.method !== "POST") return json({ error: "method" }, 405);
  const serviceKey = serviceRoleKey(deps.env);
  const kind = await readKind(req);
  if (kind === "test") return await handleTestPush(req, deps, serviceKey);
  const caller = tagCallerKind({
    cronHeader: req.headers.get("x-flow-cron") ?? "",
    cronSecret: deps.env("CRON_SECRET"),
    authorization: req.headers.get("authorization") ?? "",
    serviceKey,
  });
  if (caller === null) return json({ error: "unauthorized" }, 401);
  if (kind === null) return json({ error: "kind" }, 400);
  const supabaseUrl = deps.env("SUPABASE_URL");
  if (supabaseUrl.trim() === "" || serviceKey.trim() === "") return json({ error: "missing_key" }, 500);
  const vapid = readVapid(deps.env);
  if (!vapid) return json({ error: "missing_vapid" }, 500);
  const now = deps.now ?? (() => new Date());
  try {
    let result: { report: PushReport; reminded: string[]; gone: string[] };
    if (kind === "evening") {
      const targets = parseTargets(await rpc(deps, supabaseUrl, serviceKey, "push_evening_targets", {}));
      result = await remindEvening(
        targets,
        (target) => sendPush(deps.fetch, target, eveningMessage(target.waiting), vapid, now()),
      );
    } else {
      // The claim moves each user's mark first, so two runs in flight never send the same lines. A
      // claim no device took, with a try that can pass later, is given back for the next run, a
      // bounded number of times (push_claim.ts).
      const targets = parseCountTargets(await rpc(deps, supabaseUrl, serviceKey, "push_claim_targets", { p_kind: kind }));
      const weekStart = lastWeekStart(now());
      const message = (target: CountTarget) =>
        kind === "new" ? newLinesMessage(target.fresh, target.waiting) : weeklyMessage(target.fresh, target.waiting, weekStart);
      const claims = new PushClaims(targets.map((target) => target.user_id));
      result = await remindEvening(
        targets,
        (target) => sendPush(deps.fetch, target, message(target), vapid, now()),
        { claims },
      );
      result.reminded = [];
      const back = claims.end().released.flatMap((user) => {
        const claim = targets.find((target) => target.user_id === user)?.claim;
        return claim ? [{ user_id: user, claim }] : [];
      });
      if (back.length > 0) {
        // What the database gave back: fewer than asked when a claim was made since, or a new-lines
        // claim was already given back twice from its mark (FLOW-1174); none when the call failed.
        const answer = await giveBack(deps, supabaseUrl, serviceKey, "push_release_claims", { p_kind: kind, p_claims: back }, kind);
        const released = typeof answer === "number" && Number.isInteger(answer) && answer >= 0 ? answer : 0;
        console.info(`push-send ${kind} released=${String(released)} asked=${String(back.length)}`);
      }
    }
    const { report, reminded, gone } = result;
    if (reminded.length > 0 || gone.length > 0) {
      await rpc(deps, supabaseUrl, serviceKey, "note_push_results", { p_reminded: reminded, p_gone: gone });
    }
    console.info(`push-send ${kind} users=${report.users} sent=${report.sent} gone=${report.gone} failed=${report.failed}`);
    return json(report);
  } catch (error) {
    // The error names the step and the HTTP status (push_rpc_<name>_<status>), never a key or endpoint.
    console.error(`push-send ${kind} error=${error instanceof Error ? error.message : "unknown"}`);
    return json({ error: "push_failed" }, 500);
  }
}
