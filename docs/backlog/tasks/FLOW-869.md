<a id="flow-869"></a>
# FLOW-869 · Edge functions: download headers, CSV quoting, outbound fetch options, end-date check
- **Type:** SMALL CYCLE (edge functions) · **Status:** claimed (security, 2026-12-05, flow-869-edge-hardening) · **Source:** the weekly security scan, 2026-12-05.
- **Files:** `supabase/functions/flow-mcp/handler.ts`, `supabase/functions/flow-mcp/tools_end_date.ts`, `supabase/functions/_shared/report_csv.ts`, `supabase/functions/_shared/connectors/mercury/client.ts`, `supabase/functions/_shared/jev.ts`, `supabase/functions/_shared/invite_email.ts`, their Deno tests, a changelog fragment.

- [ ] A report download says `x-content-type-options: nosniff`.
- [ ] A CSV text cell with `;` is quoted, as one with `,` is.
- [ ] The Mercury read has a timeout that maps to the transient error; the Jev and Resend calls refuse a redirect.
- [ ] `set_line_end_date` takes only a real calendar day.

**Acceptance:** each item has a Deno test that fails on main and passes with the change.
