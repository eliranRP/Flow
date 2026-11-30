import { PRIORITY_HEADER } from "./lib/read-cap";
import { getSupabase } from "./lib/supabase";
import { preloadReadSchemas } from "./load-read-schemas";
import { signalled } from "./signalled";
import { waitForAccessToken } from "./wait-for-session";

/** What React Query hands a queryFn; the part a read passes on to readyClient. */
export type Ctx = { signal: AbortSignal };

/**
 * The Supabase client once the session has an access token; a read that needs the signed-in user starts here.
 * FLOW-1348: a queryFn passes its context, and every `rpc` of the client it gets stops when the query is cancelled
 * (so a read nobody waits for leaves the read queue, read-cap.ts). A table read chains `signalled` itself.
 * FLOW-1363: a priority read may pass no signal and is still marked (`readyClient(undefined, true)`). The shared reads that pass none
 * under one key (the company currency, a month's overrides, Jev's count, unpaid, a project's forecast, profit and cash months, recurring changes) are listed in their own files.
 * FLOW-1352: a read that several screens share (get_dashboard, cash_months, recurring_schedule, recurring_changes, missing_bills, categories, Sumit status, a project, projects_cash_month, list_my_companies) passes none: a query that
 * used its signal is cancelled, and reverted, when its last observer leaves, and the next screen, mounting in the same commit, sent it again.
 * FLOW-1346: `priority` marks every `rpc` of the client so the read cap sends it ahead of the queued normal reads.
 */
export async function readyClient(q?: Ctx, priority = false) {
  const supabase = getSupabase();
  if (!supabase) throw new Error("supabase");
  // FLOW-1273: every read starts here, so the schemas that parse its answer load beside it (one shared fetch, kept lazy).
  preloadReadSchemas();
  await waitForAccessToken(supabase);
  if (q == null && !priority) return supabase;
  const send = supabase.rpc.bind(supabase);
  const rpc = (...args: Parameters<typeof send>) => {
    const call = send(...args);
    // A test double of the builder may have no setHeader (as with `signalled`'s abortSignal).
    return signalled(priority && typeof call.setHeader === "function" ? call.setHeader(PRIORITY_HEADER, "1") : call, q?.signal);
  };
  return Object.create(supabase, { rpc: { value: rpc } }) as typeof supabase;
}
