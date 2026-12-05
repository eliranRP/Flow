<a id="flow-874"></a>
# FLOW-874 · Kept reads: the put-back checks the company list, and a missing list drops nothing
- **Type:** SMALL CYCLE (app) · **Status:** claimed (security, 2026-12-05, flow-874-kept-reads) · **Source:** the FLOW-862 review (#1318), 2026-11-28; the weekly security scan, 2026-12-05.
- **Files:** `app/src/kept-reads.ts`, `app/src/team-api.ts`, `app/src/team-queries.ts`, `app/src/kept-reads.test.ts`, `app/src/team-queries-kept.test.ts`, a changelog fragment.

- [ ] The put-back (restoreKeptReads) checks the rows it read against the company list that came in while it read them: a company no longer listed is not put back, and its rows go.
- [ ] A company list with no payload (the fallback of list_my_companies) drops no kept read.
- [ ] The call site in team-queries.ts has tests: a listed answer drops the others, a missing one drops nothing.

**Acceptance:** each item has a vitest test that fails on main and passes with the change.
