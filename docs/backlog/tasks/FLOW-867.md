<a id="flow-867"></a>
# FLOW-867 · The Mercury functions load supabase-js from npm, with a frozen lock
- **Type:** SMALL CYCLE (infra) · **Status:** done (#1401) · **Source:** the weekly security scan, 2026-12-05.
- **Files:** `supabase/functions/mercury-connect/` and `supabase/functions/mercury-sync/` (`deno.json`, `import_map.json`, `deno.lock`), `scripts/edge-imports-locked.test.mjs`, `docs/security/known-attacks.md` (F2), a changelog fragment.

- [x] mercury-connect and mercury-sync import `npm:@supabase/supabase-js@2.57.4` (the same version, and the same auth, postgrest, realtime, storage and functions packages, as before) instead of a URL. Their `deno.lock` now holds the registry integrity of every package they load, and their `deno.json` reads it frozen, as flow-mcp and the connectors already do.
- [x] `scripts/edge-imports-locked.test.mjs` fails if an edge function maps an import to a URL or to an unpinned version, or maps imports without a frozen lock beside it.
- [x] known-attacks.md F2 checks the lock as well as the pin.

**Acceptance:** the new test passes (it failed on main); `deno check` of both functions passes with the frozen lock.
