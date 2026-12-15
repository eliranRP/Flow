<a id="flow-877"></a>
# FLOW-877 · Edge functions and the PR check: bounded internal calls, nosniff, exact test pins, the concurrency group
- **Type:** SMALL CYCLE (edge functions + CI) · **Status:** in-progress (#1440) · **Source:** the weekly security scan, 2026-12-12.
- **Files:** `supabase/functions/_shared/http.ts`, `jev_tag_rest.ts`, `jev_key.ts`, `jev_kick.ts`, `invite_email.ts`, `push_send.ts`, `supabase/functions/flow-mcp/handler.ts`, `supabase/functions/mercury-connect/index.ts`, `supabase/functions/mercury-sync/index.ts`, their Deno tests (`_shared/internal_call_test.ts`, `invite_email_test.ts`, `flow-mcp/handler_outbound_test.ts`, `handler_tools_test.ts`), the `_shared` tests' `@std/assert` imports, `.github/workflows/pr.yml`, `scripts/ci-cd.test.mjs`, `scripts/edge-imports-locked.test.mjs`, a changelog fragment.

- [x] Every call to SUPABASE_URL that carries the service key, the caller's token or the cron secret refuses a redirect and has a timeout.
- [x] The functions' JSON answers and flow-mcp's JSON and event-stream answers say `x-content-type-options: nosniff`.
- [x] The `_shared` Deno tests (run with `--no-lock`) import `@std/assert` at an exact version; the PR check's Playwright image is pinned by digest.
- [x] The PR check's concurrency group for a pull request and for a manual run on a branch never match.

**Acceptance:** each item has a Deno or scripts test that fails on main and passes with the change.
