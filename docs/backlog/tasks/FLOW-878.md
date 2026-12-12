<a id="flow-878"></a>
# FLOW-878 · mercury-connect and mercury-sync on the app's supabase-js
- **Type:** SMALL CYCLE (edge functions) · **Status:** claimed (security, 2026-12-12, flow-878-edge-supabase-js) · **Source:** the weekly security scan, 2026-12-12.
- **Files:** `supabase/functions/mercury-connect/deno.json`, `deno.lock`, `supabase/functions/mercury-sync/deno.json`, `deno.lock`, a changelog fragment.

- [ ] Both functions import `npm:@supabase/supabase-js@2.120.0`, the version the app uses, in the same layout; both locks are re-locked and frozen, and `deno check` passes for both.

**Acceptance:** `deno check` of both functions with their frozen locks, and `node --test scripts/edge-imports-locked.test.mjs`.
