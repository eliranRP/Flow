<a id="flow-866"></a>
# FLOW-866 · Dev tools on patched cross-spawn, minimatch and ws
- **Type:** SMALL CYCLE (infra) · **Status:** done (#1400) · **Source:** the weekly security scan, 2026-12-05 (`pnpm audit` on the dev dependencies).
- **Files:** `package.json` (`pnpm.overrides`), `pnpm-lock.yaml`, the FLOW-860 to FLOW-865 status lines, a changelog fragment.

- [x] `pnpm.overrides` lift cross-spawn 7 to 7.1.2 or later, minimatch 11 to 11.0.10 or later, and ws 8 to 8.23.1 or later. They come in through eslint, typescript-eslint and wrangler; the shipped app and the edge functions don't use them (`pnpm audit --prod` was already clean). Every new version is more than 3 days old, so the FLOW-864 cooldown holds. The minimatch selector stays wide (every minimatch below 11.0.10, not only 11.x), as #902 set it: it also moves the 5.x copy that @redocly/openapi-core asks for onto a fixed 11.x, and `patches/@redocly__openapi-core@1.34.20.patch` exists for that.
- [x] FLOW-860 to FLOW-865 are marked done with their PR numbers.

**Acceptance:** `pnpm audit` reports no known vulnerabilities; `pnpm install --frozen-lockfile`, lint and the quick check pass.
