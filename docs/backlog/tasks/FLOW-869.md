<a id="flow-869"></a>
# FLOW-869 · Edge functions: download headers, CSV quoting, outbound fetch options, end-date check
- **Type:** SMALL CYCLE (edge functions) · **Status:** in-progress (#1406) · **Source:** the weekly security scan, 2026-12-05.
- **Files:** `supabase/functions/flow-mcp/handler.ts`, `supabase/functions/flow-mcp/tools_end_date.ts`, `supabase/functions/_shared/report_csv.ts`, `supabase/functions/_shared/connectors/mercury/client.ts`, `supabase/functions/_shared/jev.ts`, `supabase/functions/_shared/invite_email.ts`, their Deno tests, a changelog fragment.

- [x] A report download says `x-content-type-options: nosniff`.
- [x] A CSV text cell with `;` is quoted, as one with `,` is.
- [x] The Mercury read (and its body) has a timeout that maps to the transient error, and an attachment download one that ends as no file; the Jev and Resend calls refuse a redirect.
- [x] `set_line_end_date` takes only a real calendar day.

**Acceptance:** each item has a Deno test that fails on main and passes with the change.
