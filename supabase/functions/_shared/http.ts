/** Request headers a browser preflight may send. Every function allows this same list. */
export const corsAllowHeaders = "authorization, x-client-info, apikey, content-type, x-flow-cron, x-flow-company";

export const corsHeaders: Record<string, string> = {
  "access-control-allow-origin": "*",
  "access-control-allow-headers": corsAllowHeaders,
  "access-control-allow-methods": "POST, OPTIONS",
};

/** Same methods and request headers as `corsHeaders`, with the caller's origin echoed. */
export function corsHeadersFor(origin: string): Record<string, string> {
  return {
    ...corsHeaders,
    "access-control-allow-origin": origin,
  };
}

export function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "content-type": "application/json", "x-content-type-options": "nosniff" },
  });
}

/**
 * FLOW-877: the options of a call to SUPABASE_URL that carries the service key, the caller's token or the cron
 * secret: it never follows a redirect (the key would go with it), and it gives up after `timeoutMs`.
 */
export function internalCall(timeoutMs: number): { redirect: "error"; signal: AbortSignal } {
  return { redirect: "error", signal: AbortSignal.timeout(timeoutMs) };
}

/**
 * FLOW-877: `internalCall` for a client that calls fetch itself (supabase-js's `global.fetch`). A signal the client
 * passes still aborts the call, beside the timeout.
 */
export function boundedFetch(timeoutMs: number, base: typeof fetch = fetch): typeof fetch {
  return (input, init) => {
    const bounded = internalCall(timeoutMs);
    const signal = init?.signal ? AbortSignal.any([init.signal, bounded.signal]) : bounded.signal;
    return base(input, { ...init, redirect: "error", signal });
  };
}

export function empty(): Response {
  return new Response(null, { status: 204, headers: corsHeaders });
}
