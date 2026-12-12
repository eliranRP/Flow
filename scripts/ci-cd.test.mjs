import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";

const ci = readFileSync(new URL("../.github/workflows/ci.yml", import.meta.url), "utf8");
const pr = readFileSync(new URL("../.github/workflows/pr.yml", import.meta.url), "utf8");
const push = readFileSync(new URL("./cd-push.sh", import.meta.url), "utf8");
const preflight = readFileSync(new URL("./cd-preflight.sh", import.meta.url), "utf8");

const USES_PIN = /^\s*(?:-\s*)?uses: ([A-Za-z0-9_.-]+(?:\/[A-Za-z0-9_.-]+)+)@([0-9a-f]{40}) # v\d+\.\d+\.\d+$/;
const ACTION_SHA = {
  "actions/checkout": "3d3c42e5aac5ba805825da76410c181273ba90b1",
  "actions/setup-node": "949feb2413d6458794dcd2491c4babbbce0c15c1",
  "actions/cache": "55cc8345863c7cc4c66a329aec7e433d2d1c52a9",
  "actions/cache/restore": "55cc8345863c7cc4c66a329aec7e433d2d1c52a9",
  "actions/upload-artifact": "cf430e030ddbb5b0abf93d22962f4752f3646cd9",
  "actions/download-artifact": "9000827ccba6bdab643e8b6fd33ac0654aef8333",
  "pnpm/action-setup": "73e46992e05b19abd31f2f3c20e0e7370d762115",
  "supabase/setup-cli": "689adcfb80d947100a1eab127289b97d1fb07b13",
  "denoland/setup-deno": "22d081ff2d3a40755e97629de92e3bcbfa7cf2ed",
};
const playwrightVersion = JSON.parse(readFileSync(new URL("../app/package.json", import.meta.url), "utf8")).devDependencies.playwright;
const PLAYWRIGHT_KEY = `key: \${{ runner.os }}-playwright-${playwrightVersion}`;
const PLAYWRIGHT_APT_KEY = `key: \${{ runner.os }}-playwright-apt-${playwrightVersion}-\${{ github.run_id }}\n          restore-keys: \${{ runner.os }}-playwright-apt-${playwrightVersion}\n`;
// The readers restore the apt cache by prefix (no run id), and only check (storybook) writes it.
const PLAYWRIGHT_APT_READ_KEY = `key: \${{ runner.os }}-playwright-apt-${playwrightVersion}-none\n          restore-keys: \${{ runner.os }}-playwright-apt-${playwrightVersion}\n`;
const APT_WRITER = "check-storybook";
const INSTALL_DEPS = "run: bash scripts/ci-apt-cache.sh install";
const APT_RESTORE = "run: bash scripts/ci-apt-cache.sh restore";
const APT_SAVE = "run: bash scripts/ci-apt-cache.sh save";
const DENO_SHA256_X64 = "c6527f24f4b16031d3ae4fa9f658d5f11534c8d84ce7dc8502420280919c3490";
const DENO_SHA256_ARM64 = "c832298b1ad4422481334855f6003e0f54145762c5a134f20a489511d2f65bbf";
const SUPABASE_SHA256_AMD64 = "f6089a86fb9d9221c958193a277338daddd6822f706929943812fa32e106c86d";
const SUPABASE_SHA256_ARM64 = "0cd35fea97c2c93dce8a2cd661311be88c107233946cbe3692566196238859c5";

/** @param {string} name */
function job(name) {
  return jobIn(ci, name);
}

/** @param {string} text @param {string} name */
function jobIn(text, name) {
  const marker = `\n  ${name}:\n`;
  const start = text.indexOf(marker);
  assert.ok(start >= 0, name);
  const rest = text.slice(start + 1);
  const next = rest.slice(1).search(/\n {2}[a-z0-9-]+:\n/);
  return next === -1 ? rest : rest.slice(0, next + 1);
}

/** @param {string} text */
function usesProblems(text) {
  /** @type {string[]} */
  const problems = [];
  for (const line of text.split("\n")) {
    if (!/^\s*(?:-\s*)?uses:/.test(line)) continue;
    const match = USES_PIN.exec(line);
    if (!match || ACTION_SHA[match[1]] !== match[2]) problems.push(line.trim());
  }
  return problems;
}

/** @param {string} body */
function installDepsStep(body) {
  const marker = "      - name: Install Playwright system dependencies\n";
  const start = body.indexOf(marker);
  if (start < 0) return "";
  const rest = body.slice(start);
  const next = rest.slice(marker.length).search(/\n      - /);
  return next === -1 ? rest : rest.slice(0, marker.length + next);
}

/** @param {string} text */
function playwrightProblems(text) {
  /** @type {string[]} */
  const problems = [];
  for (const name of ["check-storybook", "check-storybook-dark", "check-perf", "check-stories", "e2e-shard"]) {
    const body = jobIn(text, name);
    if (!body.includes(PLAYWRIGHT_KEY)) problems.push(`${name} cache key`);
    if (body.includes("env.ImageOS") || body.includes("env.ImageVersion")) problems.push(`${name} runner image`);
    const step = installDepsStep(body);
    if (!step.includes(INSTALL_DEPS)) problems.push(`${name} install-deps`);
    if (/\bif:/.test(step)) problems.push(`${name} install-deps condition`);
    const restoreAt = body.indexOf(APT_RESTORE);
    const depsAt = body.indexOf(INSTALL_DEPS);
    const saveAt = body.indexOf(APT_SAVE);
    if (restoreAt < 0 || !(restoreAt < depsAt)) problems.push(`${name} apt cache order`);
    if (name === APT_WRITER) {
      if (!body.includes(PLAYWRIGHT_APT_KEY)) problems.push(`${name} apt cache key`);
      if (saveAt < 0 || !(depsAt < saveAt)) problems.push(`${name} apt cache order`);
    } else {
      if (saveAt >= 0) problems.push(`${name} saves the apt cache`);
      if (!body.includes(PLAYWRIGHT_APT_READ_KEY)) problems.push(`${name} apt cache key`);
    }
  }
  return problems;
}

/**
 * @param {string} text
 * @param {string} jobName
 * @param {string} from
 * @param {string} to
 */
function replaceInJob(text, jobName, from, to) {
  const body = jobIn(text, jobName);
  assert.equal(body.includes(from), true, from);
  const replaced = body.replace(from, to);
  const at = text.indexOf(body);
  assert.ok(at >= 0, jobName);
  return text.slice(0, at) + replaced + text.slice(at + body.length);
}

/** @param {string} script */
function checksumProblems(script) {
  /** @type {string[]} */
  const problems = [];
  const denoAt = script.indexOf("deno_version=");
  const supabaseAt = script.indexOf("supabase_version=");
  const deno = script.slice(denoAt, supabaseAt);
  const supabase = script.slice(supabaseAt);
  const ordered = (section, unpack) => {
    const curl = section.indexOf("curl ");
    const verify = section.indexOf("verify_sha256 ");
    const unpackAt = section.indexOf(unpack);
    return curl >= 0 && verify > curl && unpackAt > verify;
  };
  if (!ordered(deno, "unzip ")) problems.push("deno order");
  if (!ordered(supabase, "tar ")) problems.push("supabase order");
  for (const hash of [DENO_SHA256_X64, DENO_SHA256_ARM64, SUPABASE_SHA256_AMD64, SUPABASE_SHA256_ARM64]) {
    if (!script.includes(hash)) problems.push(hash);
  }
  return problems;
}

test("CI keeps the hosted and reviewer builds apart and skips live writers", () => {
  // Pull requests are checked by the pr workflow and the pre-push hook. main runs this workflow on every push.
  assert.match(ci, /\non:\n {2}push:\n {4}branches:\n {6}- main\n {2}workflow_dispatch:\n/);
  assert.equal(ci.includes("pull_request:"), false);
  assert.equal(ci.includes("head.repo.full_name"), false);
  assert.match(job("plan"), /run: bash scripts\/ci-deploy-plan\.sh\n/);
  assert.match(job("plan"), /FLOW_DEPLOY_BATCH: "5"\n/);
  assert.match(job("plan"), /fetch-depth: 0\n/);
  assert.match(job("plan"), /deployments: read\n/);
  for (const name of ["lint", "check-core", "check-app", "check-storybook", "check-storybook-dark", "check-perf", "build-storybook", "e2e-shard"]) {
    assert.match(job(name), /\n {4}needs: \[plan\]\n {4}if: needs\.plan\.outputs\.run == 'true'\n/, name);
  }
  // The stories shards wait for the one Storybook build, and download it.
  assert.match(job("check-stories"), /\n {4}needs: \[plan, build-storybook\]\n {4}if: needs\.plan\.outputs\.run == 'true'\n/);
  assert.equal(job("check-stories").includes("pnpm build-storybook"), false);
  assert.match(job("check-stories"), /uses: actions\/download-artifact@9000827ccba6bdab643e8b6fd33ac0654aef8333 # v8\.0\.2\n {8}with:\n {10}name: storybook-static\n {10}path: app\/storybook-static\n/);
  assert.match(job("build-storybook"), /run: pnpm build-storybook\n/);
  assert.match(job("build-storybook"), /name: storybook-static\n {10}path: app\/storybook-static\n/);
  // check and e2e are the required checks. They are gates that run always and pass only on success.
  assert.match(job("check"), /needs: \[plan, check-core, check-app, check-storybook, check-storybook-dark, check-perf, check-stories, build-storybook\]\n {4}if: always\(\) && needs\.plan\.outputs\.run == 'true'\n/);
  assert.match(job("check"), /test "\$CORE" = success\n/);
  for (const name of ["CORE", "APP", "STORYBOOK", "STORYBOOK_DARK", "STORIES", "STORYBOOK_BUILD"]) {
    assert.match(job("check"), new RegExp(`test "\\$${name}" = success\n`), name);
  }
  assert.match(job("e2e"), /needs: \[plan, e2e-shard\]\n {4}if: always\(\) && needs\.plan\.outputs\.run == 'true'\n/);
  assert.match(job("e2e"), /test "\$SHARDS" = success\n/);
  assert.match(ci, /pnpm check:bundle/);
  assert.match(ci, /pnpm check:reviewer-bundle/);
  // check (core) typechecks before it builds, so its two builds are vite alone, not `pnpm build` (which runs tsc again).
  const core = job("check-core");
  assert.equal(/run: pnpm build\n/.test(core), false);
  assert.equal((core.match(/run: pnpm --filter @flow\/app exec vite build\n/g) ?? []).length, 1);
  assert.equal((core.match(/pnpm --filter @flow\/app exec vite build\n/g) ?? []).length, 2);
  assert.match(ci, /bash scripts\/ci-supabase-start\.sh -x studio,postgres-meta,logflare,vector,mailpit,imgproxy,supavisor,realtime /);
  assert.match(ci, /supabase test db/);
  // FLOW-812: the sweeps on two runners and the rest of the suite on four, split by one title, so
  // every test runs once; the database checks on a seventh runner.
  assert.match(job("e2e-shard"), /pnpm test:e2e --shard=\$\{\{ matrix\.shard \}\} \$\{\{ matrix\.filter \}\} "no enabled control is a no-op"\n/);
  assert.ok(job("e2e-shard").includes(`        include:
          - part: database
          - { part: 1/4, shard: 1/4, filter: --grep-invert }
          - { part: 2/4, shard: 2/4, filter: --grep-invert }
          - { part: 3/4, shard: 3/4, filter: --grep-invert }
          - { part: 4/4, shard: 4/4, filter: --grep-invert }
          - { part: sweeps 1/2, shard: 1/2, filter: --grep }
          - { part: sweeps 2/2, shard: 2/2, filter: --grep }
    steps:
`));
  assert.equal((job("e2e-shard").match(/if: matrix\.part == 'database'\n/g) ?? []).length, 5);
  // flow-mcp's smoke reads the local API, so the first Playwright shard runs it and the others do not.
  assert.match(job("e2e-shard"), /name: flow-mcp answers on the local API\n {8}if: matrix\.part == '1\/4'\n {8}run: bash scripts\/mcp-function-smoke\.sh\n/);
  assert.equal((job("e2e-shard").match(/mcp-function-smoke/g) ?? []).length, 1);
  assert.match(jobIn(pr, "e2e"), /name: flow-mcp answers on the local API\n {8}if: matrix\.part == '1\/4'\n {8}run: bash scripts\/mcp-function-smoke\.sh\n/);
  assert.equal((jobIn(pr, "e2e").match(/mcp-function-smoke/g) ?? []).length, 1);
  assert.match(job("e2e-shard"), /if: matrix\.part != 'database'\n {8}run: \|\n {10}set -euo pipefail\n {10}eval "\$\(bash scripts\/ci-local-supabase-env\.sh\)"\n/);
  // Seven story runners, each with three of the every-story test's groups and a seventh of the other specs.
  // With them the run holds 20 jobs at once, GitHub Free's limit: an eighth runner waited for a free slot.
  assert.match(job("check-stories"), /shard: \[1, 2, 3, 4, 5, 6, 7\]\n/);
  assert.match(job("check-stories"), /pnpm test:storybook:smoke --grep "every static story" --shard=\$\{\{ matrix\.shard \}\}\/7\n/);
  assert.match(job("check-stories"), /pnpm test:storybook:smoke --grep-invert "every static story" --shard=\$\{\{ matrix\.shard \}\}\/7\n/);
  const storySpec = readFileSync(new URL("../app/e2e/storybook-static.spec.ts", import.meta.url), "utf8");
  assert.equal(Number(/const STORY_SHARDS = (\d+);/.exec(storySpec)?.[1]) % 7, 0);
  // Light and dark are two jobs, each one vitest project, so they run side by side.
  assert.match(job("check-storybook"), /run: pnpm --filter @flow\/app exec vitest run --project storybook\n/);
  assert.match(job("check-storybook-dark"), /run: pnpm --filter @flow\/app exec vitest run --project storybook-dark\n/);
  assert.equal(job("check-storybook-dark").includes("--project storybook\n"), false);
  assert.equal(job("check-storybook-dark").includes("actions/cache@"), false);
  assert.match(job("check-perf"), /pnpm --filter @flow\/app test:perf\n/);
  // The speed test's Playwright config builds its own dist (playwright.perf.config.ts), so check-perf builds nothing else.
  assert.equal(job("check-perf").includes("pnpm build"), false);
  assert.equal(job("check-storybook").includes("test:perf"), false);
  assert.equal(ci.includes("check-unit"), false);
  assert.match(
    job("check-core"),
    /name: Mercury connector tests\n {8}env:\n {10}MERCURY_FIXTURE_DENYLIST: \$\{\{ secrets\.MERCURY_FIXTURE_DENYLIST \}\}/,
  );
  // check-core runs all of test:unit, @flow/app included. A new part of test:unit fails this pin
  // until CI runs it too.
  const rootPackage = JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8"));
  // check-core excludes the root package by name ('!flow'), so its own test script does not run there.
  assert.equal(rootPackage.name, "flow");
  const rootScripts = rootPackage.scripts;
  const deno1 = "deno test --no-prompt --no-lock --node-modules-dir=none --ignore=supabase/functions/_shared/connectors supabase/functions/_shared";
  const deno2 = "deno test --no-prompt --node-modules-dir=none --config supabase/functions/_shared/connectors/deno.json supabase/functions/_shared/connectors";
  assert.equal(rootScripts["test:unit"], `node --test scripts/*.test.mjs && pnpm -r --if-present test && ${deno1} && ${deno2}`);
  const unitStep = job("check-core").slice(job("check-core").indexOf("- name: Unit tests"));
  for (const part of ["node --test scripts/*.test.mjs", "pnpm -r --if-present --filter '!flow' --filter '!@flow/app' test", deno1, deno2]) {
    assert.ok(unitStep.includes(`\n          ${part}\n`), part);
  }
  // check-app runs the @flow/app part, in two halves.
  const appPackage = JSON.parse(readFileSync(new URL("../app/package.json", import.meta.url), "utf8"));
  assert.equal(appPackage.name, "@flow/app");
  assert.equal(appPackage.scripts.test, "vitest run --project unit");
  assert.match(job("check-app"), /shard: \[1, 2\]\n/);
  assert.match(job("check-app"), /run: pnpm --filter @flow\/app test --shard=\$\{\{ matrix\.shard \}\}\/2\n/);
  assert.equal((job("check-core").match(/secrets\.MERCURY_FIXTURE_DENYLIST/g) ?? []).length, 1);
  assert.match(job("check-core"), /run: \|\n {10}pnpm test:connectors\n {10}node scripts\/check-deny-list\.mjs\n/);
  assert.match(ci, /node scripts\/check-migration-order.mjs/);
  assert.match(ci, /node scripts\/check-migration-transaction.mjs/);
  assert.match(job("e2e-shard"), /bash scripts\/cd-preflight.sh/);
  assert.match(job("e2e-shard"), /bash scripts\/cd-dry-run-pending.sh/);
  assert.match(job("e2e-shard"), /FLOW_CD_PREFLIGHT_LOCAL=1/);
  assert.equal(job("deploy").includes("FLOW_CD_PREFLIGHT_LOCAL"), false);
});

test("deploy runs only after CI on a push to main, and the bundle is checked before the migration", () => {
  assert.equal(existsSync(new URL("../.github/workflows/cd.yml", import.meta.url)), false);
  const deploy = job("deploy");
  assert.match(deploy, /needs: \[plan, lint, check, e2e\]/);
  assert.match(deploy, /if: needs\.plan\.outputs\.deploy == 'true' && github\.ref == 'refs\/heads\/main'/);
  assert.equal(deploy.includes("outputs.run"), false);
  assert.match(deploy, /environment: production/);
  assert.match(deploy, /group: cd-production/);
  assert.match(deploy, /cancel-in-progress: false/);
  assert.match(deploy, /actions\/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1 # v7\.0\.1/);
  assert.match(deploy, /persist-credentials: false/);
  assert.match(deploy, /pnpm\/action-setup@73e46992e05b19abd31f2f3c20e0e7370d762115 # v6\.1\.1/);
  assert.match(deploy, /actions\/setup-node@949feb2413d6458794dcd2491c4babbbce0c15c1 # v7\.1\.0/);
  assert.match(deploy, /supabase\/setup-cli@689adcfb80d947100a1eab127289b97d1fb07b13 # v3\.2\.0/);
  assert.match(deploy, /SUPABASE_DB_URL/);
  assert.match(deploy, /CLOUDFLARE_API_TOKEN/);
  assert.match(deploy, /CLOUDFLARE_ACCOUNT_ID/);
  assert.match(readFileSync(new URL("./cd-mcp-secrets.mjs", import.meta.url), "utf8"), /process\.exit\(1\)/);
  assert.match(deploy, /SUPABASE_ACCESS_TOKEN/);
  assert.equal(deploy.includes("FLOW_MCP_SIGNING_KEY"), false);
  assert.match(deploy, /FLOW_MCP_PEPPER/);
  assert.match(deploy, /node scripts\/cd-mcp-secrets\.mjs/);
  assert.match(deploy, /--env-file/);
  assert.match(deploy, /functions deploy flow-mcp --project-ref sxqpnetmtufkzowutduq/);
  assert.match(deploy, /functions deploy jev-tag --project-ref sxqpnetmtufkzowutduq/);
  assert.match(deploy, /functions deploy push-send --project-ref sxqpnetmtufkzowutduq/);
  assert.match(job("check-core"), /denoland\/setup-deno@22d081ff2d3a40755e97629de92e3bcbfa7cf2ed # v2\.0\.5/);
  const coreDist = job("check-core");
  const upload = coreDist.indexOf("uses: actions/upload-artifact@cf430e030ddbb5b0abf93d22962f4752f3646cd9 # v7.0.2");
  assert.ok(upload > coreDist.indexOf("pnpm check:bundle\n") && upload < coreDist.indexOf("rm -rf app/dist"));
  // The module graph sits beside dist; deploy's check:bundle reads it, so it rides in the same artifact.
  assert.match(coreDist, /name: hosted-dist\n {10}path: \|\n {12}app\/dist\n {12}app\/bundle-graph\.json\n {10}retention-days: 1\n/);
  assert.equal(deploy.includes("FLOW_JWT_LEGACY"), false);
  assert.equal(deploy.includes("FLOW_SECRET_KEY"), false);
  assert.equal(deploy.includes("service_role"), false);
  assert.equal(deploy.includes("SUPABASE_DB_PASSWORD"), false);
  assert.equal(deploy.includes("npx"), false);
  assert.equal(deploy.includes("VITE_REVIEWER_BUILD"), false);
  assert.equal(deploy.includes("CD skipped"), false);
  assert.equal(deploy.includes("reviewer-dist"), false);
  assert.equal(deploy.includes("db reset"), false);
  assert.match(deploy, /pnpm exec wrangler pages deploy app\/dist/);
  assert.match(deploy, /project-name=flow-app/);
  assert.match(deploy, /--branch=main/);
  assert.match(deploy, /cd-smoke.sh/);

  // deploy reuses check (core)'s hosted dist: no build, no stamp, and the bundle is checked again before the migration.
  assert.equal(deploy.includes("pnpm build"), false);
  assert.equal(deploy.includes("stamp-build.mjs"), false);
  const download = deploy.indexOf("uses: actions/download-artifact@9000827ccba6bdab643e8b6fd33ac0654aef8333 # v8.0.2");
  // Stored relative to app/, so it lands as app/dist and app/bundle-graph.json.
  assert.match(deploy, /name: hosted-dist\n {10}path: app\n/);
  const build = download;
  const guard = deploy.indexOf("pnpm check:bundle");
  const migrate = deploy.indexOf("cd-push.sh");
  const publish = deploy.indexOf("pnpm exec wrangler");
  const smoke = deploy.indexOf("cd-smoke.sh");
  const validate = deploy.indexOf("cd-mcp-secrets.mjs");
  const probe = deploy.indexOf("functions list");
  const secretsFile = deploy.indexOf("--env-file");
  const fn = deploy.indexOf("functions deploy flow-mcp");
  const jevFn = deploy.indexOf("functions deploy jev-tag");
  const mktemp = deploy.indexOf("mktemp");
  const preflightStep = deploy.indexOf("bash scripts/cd-preflight.sh");
  assert.ok(build >= 0 && guard > build && migrate > guard && publish > migrate && smoke > publish);
  assert.ok(validate >= 0 && validate < probe && probe < migrate && publish < mktemp && mktemp < secretsFile && secretsFile < fn && fn < jevFn && jevFn < smoke);
  const mercuryConnect = deploy.indexOf("functions deploy mercury-connect");
  const mercurySync = deploy.indexOf("functions deploy mercury-sync");
  assert.ok(probe < preflightStep && preflightStep < mercuryConnect && mercuryConnect < mercurySync && mercurySync < migrate);
  // FLOW-1384: SUMIT is gone; no SUMIT function is deployed.
  assert.equal(deploy.includes("functions deploy sumit-"), false);
  // FLOW-1391: the deploy retires what is left of SUMIT, after the Mercury functions and before the migration.
  const retire = deploy.indexOf("bash scripts/cd-retire-sumit.sh");
  assert.ok(mercurySync < retire && retire < migrate);
  assert.equal(deploy.slice(probe, migrate).includes("mktemp"), false);
  assert.equal(deploy.slice(probe, migrate).includes("FLOW_MCP_PEPPER"), false);
  assert.equal(deploy.slice(probe, migrate).includes("functions deploy flow-mcp"), false);
  assert.equal(deploy.slice(probe, migrate).includes("functions deploy jev-tag"), false);
  assert.match(deploy, /mktemp "\$RUNNER_TEMP\/flow-mcp-secrets\.XXXXXX"/);
  assert.match(deploy, /trap 'rm -f "\$envfile"' EXIT INT TERM/);
  assert.match(deploy, /if: always\(\)/);

  assert.match(push, /cd-preflight.sh/);
  assert.match(push, /db push --db-url/);
  assert.ok(push.indexOf("db push --db-url") < push.indexOf("bash scripts/check-connector-cron.sh"));
  assert.equal(preflight.includes("check-connector-cron"), false);
  const e2e = job("e2e-shard");
  assert.match(e2e, /bash scripts\/check-connector-cron\.sh/);
  assert.ok(e2e.indexOf("supabase test db") < e2e.indexOf("check-connector-cron.sh"));
  const psql = "run: bash scripts/ci-apt-cache.sh psql";
  assert.ok(e2e.includes(psql) && e2e.indexOf(psql) < e2e.indexOf("check-connector-cron.sh"));
  assert.ok(job("deploy").includes(psql));
  // FLOW-1319: the live smoke installs Playwright's system packages from the apt cache, not only from the mirror.
  const deployJob = job("deploy");
  const smokeAt = deployJob.indexOf("name: Read-only smoke of the live app");
  const aptRestoreAt = deployJob.indexOf(APT_RESTORE);
  assert.ok(aptRestoreAt > 0 && aptRestoreAt < smokeAt, "deploy restores the apt packages before the smoke");
  assert.ok(deployJob.includes(`uses: actions/cache/restore@55cc8345863c7cc4c66a329aec7e433d2d1c52a9 # v6.1.0\n        with:\n          path: ~/.cache/flow-apt\n          ${PLAYWRIGHT_APT_READ_KEY}`));
  // Every apt-get that reaches the mirror goes through scripts/ci-apt-cache.sh, with its time limit.
  assert.equal(/apt-get (update|install)/.test(ci), false);
  assert.equal(ci.includes("exec playwright install-deps"), false);
  assert.equal(push.includes("--include-seed"), false);
  assert.equal(push.includes("db reset"), false);
  assert.match(preflight, /SET TRANSACTION READ ONLY/);
  assert.match(preflight, /-q -At -F '\|'/);
  assert.match(preflight, /cd-output.mjs read-only/);
  assert.match(preflight, /cd-output.mjs counts/);
  assert.match(preflight, /cd-output.mjs dry-run --target remote/);
  assert.match(preflight, /node scripts\/cd-output\.mjs preflight-kind --target local "\$kind" <\/dev\/null/);
  assert.match(preflight, /node scripts\/cd-output\.mjs preflight-kind --target remote "\$kind" <\/dev\/null/);
  assert.match(preflight, /db push --db-url "\$SUPABASE_DB_URL" --dry-run --output-format json/);
  assert.match(readFileSync(new URL("./cd-dry-run-pending.sh", import.meta.url), "utf8"), /--output-format json/);
  assert.match(preflight, /--dry-run/);
  assert.match(preflight, /preflight-r23.sql/);
  assert.match(preflight, /backfill-recorded/);
  assert.match(preflight, /rule-risk/);
  assert.equal(preflight.includes("tr -d"), false);
  assert.equal(preflight.includes("Preflight failed"), false);
  const owners = readFileSync(new URL("../.github/CODEOWNERS", import.meta.url), "utf8");
  assert.match(owners, /^supabase\/migrations\/ @eliranRP$/m);
  assert.match(owners, /^supabase\/migrations\.lock @eliranRP$/m);
  assert.match(owners, /^scripts\/cd-\* @eliranRP$/m);
  assert.match(owners, /^scripts\/check-migration-order\.mjs @eliranRP$/m);
  assert.match(owners, /^scripts\/check-migration-transaction\.mjs @eliranRP$/m);
  assert.match(owners, /^scripts\/preflight-r23\.sql @eliranRP$/m);
  assert.match(owners, /^\.github\/workflows\/ @eliranRP$/m);
  assert.match(owners, /^\.github\/CODEOWNERS @eliranRP$/m);
  assert.match(owners, /^package\.json @eliranRP$/m);
  assert.match(owners, /^pnpm-lock\.yaml @eliranRP$/m);
  assert.match(owners, /^supabase\/config\.toml @eliranRP$/m);
  const smokeScript = readFileSync(new URL("./cd-smoke.sh", import.meta.url), "utf8");
  assert.match(smokeScript, /cd-output\.mjs" equals/);
  assert.match(smokeScript, /\/settings\?preview=1/);
  assert.match(smokeScript, /settings_code" != "200"/);
});

test("CI bounds every job, cancels only pull requests, and installs Playwright browsers once", () => {
  assert.match(ci, /group: ci-\$\{\{ github\.workflow \}\}-\$\{\{ github\.ref \}\}/);
  assert.match(ci, /cancel-in-progress: \$\{\{ github\.ref != 'refs\/heads\/main' \}\}/);
  assert.match(job("deploy"), /cancel-in-progress: false/);
  for (const name of ["lint", "check-core", "check-app", "check-storybook", "check-storybook-dark", "check-perf", "check-stories", "build-storybook", "e2e-shard"]) {
    assert.match(job(name), /timeout-minutes: 20\n/, name);
  }
  for (const name of ["check", "e2e"]) {
    assert.match(job(name), /timeout-minutes: 5\n/, name);
  }
  assert.match(job("deploy"), /timeout-minutes: 30\n/);
  const liveSmoke = job("deploy");
  assert.ok(liveSmoke.indexOf("bash scripts/cd-smoke.sh") < liveSmoke.indexOf("Read-only smoke of the live app"));
  assert.equal(liveSmoke.includes("::add-mask::$SMOKE_PASSWORD"), false);
  assert.match(liveSmoke, /SMOKE_EMAIL or SMOKE_PASSWORD is unset/);
  assert.match(liveSmoke, /Warning: read-only smoke skipped/);
  assert.match(liveSmoke, /GITHUB_STEP_SUMMARY/);
  assert.match(liveSmoke, /does not fail the deploy/);
  assert.match(liveSmoke, /exit 0/);
  assert.match(liveSmoke, /Production is already live/);
  assert.match(liveSmoke, /What failed:/);
  assert.match(liveSmoke, /The step log has the Playwright output/);
  // The smoke reads the open company's name from list_my_companies; no fixed company name in CI.
  assert.equal(/SMOKE_COMPANY_NAME:/.test(liveSmoke), false);
  assert.equal(liveSmoke.includes("tail "), false);
  assert.match(liveSmoke, /exit 1/);
  const smokeConfig = JSON.parse(execFileSync(process.execPath, [
    "--experimental-strip-types",
    "--input-type=module",
    "-e",
    `const mod = await import(${JSON.stringify(new URL("../app/playwright.smoke.config.ts", import.meta.url).href)});
     const config = mod.default;
     const reporter = config.reporter ?? [];
     process.stdout.write(JSON.stringify({
       retries: config.retries,
       baseURL: config.use?.baseURL ?? null,
       reporter: reporter.map((entry) => Array.isArray(entry) ? entry[0] : entry),
       defaultHost: mod.defaultSmokeHost,
       override: mod.smokeBaseURL({ SMOKE_BASE_URL: " http://127.0.0.1:43123 " }),
       blank: mod.smokeBaseURL({ SMOKE_BASE_URL: "   " }),
     }));`,
  ], {
    encoding: "utf8",
    env: { ...process.env, SMOKE_BASE_URL: "" },
  }));
  assert.equal(smokeConfig.retries, 1);
  assert.equal(smokeConfig.baseURL, "https://flow-app-dx5.pages.dev");
  assert.equal(smokeConfig.defaultHost, "https://flow-app-dx5.pages.dev");
  assert.equal(smokeConfig.override, "http://127.0.0.1:43123");
  assert.equal(smokeConfig.blank, "https://flow-app-dx5.pages.dev");
  assert.ok(smokeConfig.reporter.some((entry) => String(entry).endsWith("smoke-retry-reporter.ts")));
  const smokeSpec = readFileSync(new URL("../app/e2e/smoke-readonly.spec.ts", import.meta.url), "utf8");
  // The write guard lives in smoke-allow.ts (unit-tested there) and is anchored to the Supabase host.
  const smokeAllow = readFileSync(new URL("../app/e2e/smoke-allow.ts", import.meta.url), "utf8");
  assert.match(smokeSpec, /return isReadRequest\(request\.method\(\), request\.url\(\), hosted\.url\)/);
  assert.equal(smokeAllow.includes('if (url.includes("/auth/v1/")) return true'), false);
  assert.match(smokeAllow, /target\.origin === supabase\.origin/);
  assert.match(smokeAllow, /\/auth\/v1\/token/);
  assert.match(smokeAllow, /\/auth\/v1\/user/);
  const smokeRunbook = readFileSync(new URL("../docs/runbooks/smoke-user.md", import.meta.url), "utf8");
  assert.match(smokeRunbook, /Never set `is_demo`/);
  assert.match(smokeRunbook, /SMOKE_BASE_URL/);
  assert.equal(ci.includes("timeout-minutes: 45"), false);
  assert.equal(ci.includes("timeout-minutes: 40"), false);
  assert.equal(ci.includes("timeout-minutes: 10"), false);
  assert.equal(ci.includes("--with-deps"), false);
  assert.equal(ci.includes("env.ImageOS"), false);
  assert.equal(ci.includes("env.ImageVersion"), false);
  assert.match(ci, /timeout-minutes: 8\n\s+run: bash scripts\/ci-apt-cache\.sh install\n/);
  assert.match(ci, /timeout-minutes: 5\n\s+run: pnpm --filter @flow\/app exec playwright install chromium\n/);
  assert.match(ci, /actions\/setup-node@949feb2413d6458794dcd2491c4babbbce0c15c1 # v7\.1\.0/);
  assert.match(ci, /actions\/cache@55cc8345863c7cc4c66a329aec7e433d2d1c52a9 # v6\.1\.0/);
  // check (core) keeps the hosted dist for deploy. Only that upload exists until the next artifact is added.
  assert.equal((ci.match(/uses: actions\/upload-artifact@/g) ?? []).length, 2);
  assert.match(ci, /denoland\/setup-deno@22d081ff2d3a40755e97629de92e3bcbfa7cf2ed # v2\.0\.5/);
  assert.deepEqual(usesProblems(ci), []);
  assert.deepEqual(playwrightProblems(ci), []);
  for (const name of ["check-storybook", "check-perf", "check-stories", "e2e-shard"]) {
    const step = installDepsStep(job(name));
    assert.equal(step.includes(INSTALL_DEPS), true, `${name} install-deps`);
    assert.equal(/\bif:/.test(step), false, `${name} install-deps condition`);
    assert.equal(job(name).includes(PLAYWRIGHT_KEY), true, `${name} cache key`);
  }
  assert.equal(job("deploy").includes("FLOW_CD_PREFLIGHT_LOCAL"), false);
});

test("the homepage and /settings retry like build.txt, list reads wait for the session, and a retry-pass stays out of the summary", () => {
  const smokeScript = readFileSync(new URL("./cd-smoke.sh", import.meta.url), "utf8");
  assert.match(smokeScript, /attempts=18/);
  assert.match(smokeScript, /SMOKE_RETRY_PAUSE:-10/);
  assert.equal((smokeScript.match(/seq 1 "\$attempts"/g) ?? []).length, 3);
  assert.match(smokeScript, /homepage is not \$\{sha\} yet/);
  assert.match(smokeScript, /\/settings is not \$\{sha\} yet/);
  const homeLoop = smokeScript.slice(
    smokeScript.indexOf("home_matched=0"),
    smokeScript.indexOf('"$home_matched" != 1'),
  );
  assert.match(homeLoop, /seq 1 "\$attempts"/);
  assert.match(homeLoop, /sleep "\$pause"/);
  assert.equal(homeLoop.includes("/settings"), false);

  // FLOW-1191: the reads take their client from readyClient(), which waits for the session's token first.
  const ready = readFileSync(new URL("../app/src/ready-client.ts", import.meta.url), "utf8");
  // FLOW-1273: the schemas start loading (a comment and preloadReadSchemas()) before the token wait.
  assert.match(ready, /if \(!supabase\) throw new Error\("supabase"\);\n(?:\s+\/\/[^\n]*\n)?(?:\s+preloadReadSchemas\(\);\n)?\s+await waitForAccessToken\(supabase\);\n\s+(?:if \(q == null(?: && !priority)?\) )?return supabase;/);
  const books = readFileSync(new URL("../app/src/use-books.ts", import.meta.url), "utf8");
  // FLOW-1348: a read passes its query context (`readyClient(q)`) so a cancelled query leaves the read queue.
  // FLOW-1401: the unpaid read asks for the priority lane (`readyClient(undefined, priority)`); it still waits for the token.
  const waits = (books.match(/const supabase = await readyClient\((?:q|undefined, priority)?\);/g) ?? []).length;
  const rpcs = books.split(".rpc(").length - 1;
  const guardedFrom = (books.match(/const supabase = await readyClient\((?:q|undefined, priority)?\);\s+const \{ data, error \} = await supabase\s+\.from\(/g) ?? []).length;
  assert.equal(waits, rpcs + guardedFrom);
  assert.ok(waits >= 10);
  // FLOW-984: the review queue's read lives in use-review.ts; it waits for the token, then reads page by page.
  const review = readFileSync(new URL("../app/src/use-review.ts", import.meta.url), "utf8");
  assert.match(review, /await waitForAccessToken\(supabase\);\n\s+dropLegacyJevConnectorKey\(\);/);
  assert.match(review, /supabase\.rpc\("list_review_page", args\)/);

  const smokeSpec = readFileSync(new URL("../app/e2e/smoke-readonly.spec.ts", import.meta.url), "utf8");
  assert.match(smokeSpec, /waitForStoredSession/);
  assert.ok(smokeSpec.indexOf("await waitForStoredSession(page)") < smokeSpec.indexOf("await Promise.all(pending)"));
  assert.match(smokeSpec, /x-client-info/);
  assert.match(smokeSpec, /access-control-allow-headers/);
  assert.ok(smokeSpec.indexOf("const statusCall = waitStatus(page)") < smokeSpec.indexOf('openList(page, "/settings"'));
  const http = readFileSync(new URL("../supabase/functions/_shared/http.ts", import.meta.url), "utf8");
  const handler = readFileSync(new URL("../supabase/functions/flow-mcp/handler.ts", import.meta.url), "utf8");
  assert.match(http, /export const corsAllowHeaders = "authorization, x-client-info, apikey, content-type, x-flow-cron, x-flow-company"/);
  assert.match(handler, /corsHeadersFor/);
  assert.equal(handler.includes('"authorization, content-type, apikey"'), false);

  const liveSmoke = job("deploy");
  assert.match(liveSmoke, /passed on retry/);
  assert.match(liveSmoke, /The Playwright output is in the step log, not in this summary/);
  const failedAt = liveSmoke.indexOf("### Read-only smoke failed");
  const failedEnd = liveSmoke.indexOf("exit 1", failedAt);
  const failedSummary = liveSmoke.slice(failedAt, failedEnd);
  assert.equal(failedSummary.includes("$log"), false);
  assert.equal(failedSummary.includes("cat "), false);
  const retryAt = liveSmoke.indexOf("passed on retry");
  const retryBlock = liveSmoke.slice(retryAt, liveSmoke.indexOf("cat \"$log\"", retryAt));
  assert.equal(retryBlock.includes("cat \"$log\""), false);

  const warning = execFileSync(process.execPath, [
    "--experimental-strip-types",
    "--input-type=module",
    "-e",
    `const mod = await import(${JSON.stringify(new URL("../app/e2e/smoke-retry-reporter.ts", import.meta.url).href)});
     process.stdout.write(mod.retryWarning(["home › loads"]));`,
  ], { encoding: "utf8" });
  assert.match(warning, /### Warning: read-only smoke passed on retry/);
  assert.match(warning, /home › loads/);
  assert.match(warning, /not in this summary/);
  assert.equal(warning.includes("Error:"), false);
  assert.equal(warning.includes("list_unpaid"), false);
});

test("a wrong pin in one job fails, and install-deps stays unconditional", () => {
  const lintPnpm = replaceInJob(
    ci,
    "lint",
    `uses: pnpm/action-setup@${ACTION_SHA["pnpm/action-setup"]}`,
    `uses: pnpm/action-setup@${ACTION_SHA["actions/checkout"]}`,
  );
  assert.deepEqual(usesProblems(lintPnpm), [
    `- uses: pnpm/action-setup@${ACTION_SHA["actions/checkout"]} # v6.1.1`,
  ]);
  assert.equal(jobIn(lintPnpm, "e2e-shard").includes(`pnpm/action-setup@${ACTION_SHA["pnpm/action-setup"]}`), true);

  const e2eCli = replaceInJob(
    ci,
    "e2e-shard",
    `uses: supabase/setup-cli@${ACTION_SHA["supabase/setup-cli"]}`,
    `uses: supabase/setup-cli@${ACTION_SHA["actions/setup-node"]}`,
  );
  assert.deepEqual(usesProblems(e2eCli), [
    `- uses: supabase/setup-cli@${ACTION_SHA["actions/setup-node"]} # v3.2.0`,
  ]);
  assert.equal(jobIn(e2eCli, "deploy").includes(`supabase/setup-cli@${ACTION_SHA["supabase/setup-cli"]}`), true);

  const oneCache = replaceInJob(
    ci,
    "check-storybook",
    `uses: actions/cache@${ACTION_SHA["actions/cache"]}`,
    `uses: actions/cache@${ACTION_SHA["denoland/setup-deno"]}`,
  );
  assert.deepEqual(usesProblems(oneCache), [
    `uses: actions/cache@${ACTION_SHA["denoland/setup-deno"]} # v6.1.0`,
  ]);
  assert.equal(
    jobIn(oneCache, "check-storybook").split(`actions/cache@${ACTION_SHA["actions/cache"]}`).length - 1,
    1,
  );

  const swapped = ci.replace(
    `uses: actions/checkout@${ACTION_SHA["actions/checkout"]} # v7.0.1`,
    "uses: actions/checkout@v4",
  );
  assert.deepEqual(usesProblems(swapped), ["- uses: actions/checkout@v4"]);
  assert.deepEqual(usesProblems(ci), []);
  assert.deepEqual(playwrightProblems(ci), []);

  const e2eBody = jobIn(ci, "e2e-shard");
  const conditional = e2eBody.replace(
    "      - name: Install Playwright system dependencies\n",
    "      - name: Install Playwright system dependencies\n        if: steps.playwright-cache.outputs.cache-hit != 'true'\n",
  );
  const at = ci.indexOf(e2eBody);
  const withIf = ci.slice(0, at) + conditional + ci.slice(at + e2eBody.length);
  assert.deepEqual(playwrightProblems(withIf), ["e2e-shard install-deps condition"]);
  assert.equal(/\bif:/.test(installDepsStep(jobIn(withIf, "check-storybook"))), false);
});

test("every Playwright job restores the apt cache before install-deps, and only check (storybook) saves it", () => {
  const noSave = replaceInJob(ci, APT_WRITER, "      - name: Keep Playwright system packages for the next run\n        " + APT_SAVE + "\n", "");
  assert.deepEqual(playwrightProblems(noSave), [`${APT_WRITER} apt cache order`]);
  const wrongKey = replaceInJob(ci, APT_WRITER, PLAYWRIGHT_APT_KEY, "key: ${{ runner.os }}-playwright-apt-0.0.0\n");
  assert.deepEqual(playwrightProblems(wrongKey), [`${APT_WRITER} apt cache key`]);
  const readerSaves = replaceInJob(ci, "check-perf", "      - name: Install Playwright system dependencies\n", "      - name: Keep Playwright system packages for the next run\n        " + APT_SAVE + "\n      - name: Install Playwright system dependencies\n");
  assert.deepEqual(playwrightProblems(readerSaves), ["check-perf saves the apt cache"]);
  // One writer for each cache: lint saves the pnpm store, check (storybook) saves the browsers and the apt packages.
  assert.equal((ci.match(/cache: pnpm/g) ?? []).length, 1);
  assert.match(jobIn(ci, "lint"), /node-version: 26\n {10}cache: pnpm\n/);
  assert.equal((ci.match(/uses: actions\/cache@/g) ?? []).length, 2);
  assert.equal((jobIn(ci, APT_WRITER).match(/uses: actions\/cache@/g) ?? []).length, 2);
  for (const name of ["check-core", "check-app", "check-storybook", "check-storybook-dark", "check-perf", "check-stories", "build-storybook", "e2e-shard", "deploy"]) {
    const body = jobIn(ci, name);
    assert.equal(body.includes("cache: pnpm"), false, `${name} saves the pnpm store`);
    assert.ok(body.includes("uses: actions/cache/restore@55cc8345863c7cc4c66a329aec7e433d2d1c52a9 # v6.1.0\n        with:\n          path: ${{ steps.pnpm-store.outputs.path }}\n          key: node-cache-Linux-x64-pnpm-"), `${name} restores the pnpm store`);
  }
});

test("the cloud agent install script prepares pnpm, Playwright, Supabase CLI, and Deno", () => {
  const env = JSON.parse(readFileSync(new URL("../.cursor/environment.json", import.meta.url), "utf8"));
  assert.equal(env.install, "bash scripts/cloud-agent-install.sh");
  const install = readFileSync(new URL("./cloud-agent-install.sh", import.meta.url), "utf8");
  assert.match(install, /pnpm@10\.33\.3/);
  assert.match(install, /playwright install --with-deps chromium/);
  assert.match(install, /supabase_\$\{supabase_version\}_linux_/);
  assert.match(install, /deno \$\{deno_version\}/);
  assert.match(install, /\/usr\/local\/bin\/deno/);
  assert.match(install, /\/usr\/local\/bin\/supabase/);
  assert.equal(install.includes("SUPABASE_ACCESS_TOKEN"), false);
  assert.deepEqual(checksumProblems(install), []);
  const stripped = install.replaceAll("verify_sha256", "skip_sha256");
  const strippedProblems = checksumProblems(stripped);
  assert.equal(strippedProblems.includes("deno order"), true);
  assert.equal(strippedProblems.includes("supabase order"), true);
});

test("aarch64 selects the arm64 Deno checksum", () => {
  const install = readFileSync(new URL("./cloud-agent-install.sh", import.meta.url), "utf8");
  const hashesAt = install.indexOf('deno_sha256_x86_64=');
  const hashesEnd = install.indexOf("if ! command -v deno");
  const blockAt = install.indexOf('  asset="deno-x86_64-unknown-linux-gnu.zip"');
  const blockEnd = install.indexOf("  esac", blockAt);
  assert.ok(hashesAt >= 0 && hashesEnd > hashesAt && blockAt > hashesEnd && blockEnd > blockAt);
  const snippet = `${install.slice(hashesAt, hashesEnd)}\n${install.slice(blockAt, blockEnd + "  esac".length)}`;
  const selected = (arch) => execFileSync(
    "bash",
    ["-c", `arch="$1"\nuname() { echo "$arch"; }\n${snippet}\nprintf '%s\\n%s\\n' "$asset" "$deno_sha256"`, "bash", arch],
    { encoding: "utf8" },
  ).trim().split("\n");
  assert.deepEqual(selected("aarch64"), ["deno-aarch64-unknown-linux-gnu.zip", DENO_SHA256_ARM64]);
  assert.deepEqual(selected("arm64"), ["deno-aarch64-unknown-linux-gnu.zip", DENO_SHA256_ARM64]);
  assert.deepEqual(selected("x86_64"), ["deno-x86_64-unknown-linux-gnu.zip", DENO_SHA256_X64]);
});

test("verify_sha256 rejects a download that does not match the pinned checksum", () => {
  const install = readFileSync(new URL("./cloud-agent-install.sh", import.meta.url), "utf8");
  const start = install.indexOf("verify_sha256()");
  const end = install.indexOf("\n}\n", start);
  assert.ok(start >= 0 && end > start, "verify_sha256");
  const fn = install.slice(start, end + 3);
  const dir = mkdtempSync(join(tmpdir(), "cloud-sha-"));
  const file = join(dir, "blob");
  try {
    writeFileSync(file, "not-the-archive");
    const good = createHash("sha256").update("not-the-archive").digest("hex");
    execFileSync("bash", ["-c", `${fn}\nverify_sha256 "$1" "$2"`, "bash", file, good], { stdio: "pipe" });
    let failed = false;
    try {
      execFileSync("bash", ["-c", `${fn}\nverify_sha256 "$1" "$2"`, "bash", file, "0".repeat(64)], { stdio: "pipe" });
    } catch (error) {
      failed = true;
      assert.equal(error.status, 1);
    }
    assert.equal(failed, true);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("local-ci.sh runs every part of the CI suite, and the pre-push hook runs it", () => {
  // The default run's text, then the slices it sources (scripts/local-ci-parts.sh).
  const local = readFileSync(new URL("./local-ci.sh", import.meta.url), "utf8")
    + readFileSync(new URL("./local-ci-parts.sh", import.meta.url), "utf8");
  for (const part of [
    "pnpm lint",
    "node scripts/check-migration-order.mjs --base",
    "node scripts/check-migration-transaction.mjs",
    "node scripts/check-file-size.mjs",
    "node scripts/backlog-index.mjs --check",
    "node scripts/vectors-sql.mjs --check",
    "deno test --allow-env --config supabase/functions/flow-mcp/deno.json supabase/functions/flow-mcp",
    "pnpm typecheck",
    "node scripts/check-unused-app-code.mjs",
    "node scripts/check-unused-css.mjs",
    "node scripts/check-lazy-css.mjs",
    "pnpm test:unit",
    "pnpm test:connectors",
    "pnpm check:bundle",
    "pnpm check:reviewer-bundle",
    "pnpm test:storybook\n",
    "pnpm build-storybook",
    "pnpm test:storybook:smoke\n",
    "bash scripts/mcp-function-smoke.sh",
    "supabase test db supabase/tests/database",
    "bash scripts/check-db-types.sh",
    "bash scripts/cd-preflight.sh",
    "bash scripts/cd-dry-run-pending.sh",
    "bash scripts/check-connector-cron.sh",
    "pnpm test:e2e\n",
  ]) {
    assert.ok(local.includes(part), part);
    assert.ok(ci.includes(part.trim().replace(/^pnpm test:e2e$/, "pnpm test:e2e --shard")), `CI ${part}`);
  }
  const startFlags = "-x studio,postgres-meta,logflare,vector,mailpit,imgproxy,supavisor,realtime";
  assert.ok(local.includes(`supabase start ${startFlags}`), "local gate starts Supabase");
  assert.ok(ci.includes(`bash scripts/ci-supabase-start.sh ${startFlags}`), "CI starts Supabase through the script");
  // A start can reuse an older database volume: a run that needs a reset resets after it, so the
  // pgTAP files never run against another branch's migrations.
  const start = local.indexOf("supabase start -x studio,postgres-meta,logflare,vector,mailpit,imgproxy,supavisor,realtime");
  const afterStart = local.slice(start, local.indexOf("      }\n", start));
  assert.match(afterStart, /\|\| return 0\n.*resetting it.*\n\s+fi\n\s+rm -f "\$cache\/supabase-db-tree"\n\s+supabase db reset >>"\$supabase_log" 2>&1 \|\| return\n/);
  // passed() stamps the commit and marks the branch's patch. The fast gate calls it after the scoped
  // Storybook smoke and the e2e specs; --full calls it only after e2e. The same-patch exit stamps too.
  assert.match(local, /passed\(\) \{\n  record_pass\n/);
  assert.match(local, /record_pass\(\) \{\n[\s\S]*?git rev-parse --git-common-dir\)\/flow-local-ci"[\s\S]*?tail -n 50/);
  assert.equal([...local.matchAll(/^\s*record_pass$/gm)].length, 2);
  const fast = local.indexOf('  passed\n  phase "passed on ${head:0:7} (main opens');
  const scoped = local.indexOf('FLOW_STORY_SCOPE="$scope" pnpm test:storybook:smoke --reporter=line --grep "every static story"');
  assert.ok(scoped > local.indexOf("pnpm test:storybook\n") && fast > scoped);
  // A change that reaches no story (a layout, clip or secret spec alone) runs the specs, not the every-story check.
  assert.ok(local.includes('  if [[ -s "$scope" ]]; then\n    FLOW_STORY_SCOPE="$scope" pnpm test:storybook:smoke'));
  assert.ok(fast < local.indexOf("pnpm test:storybook:smoke\n"));
  assert.ok(local.indexOf("if (( ! full )); then") < fast);
  assert.ok(local.indexOf('\npassed\nphase "passed on ${head:0:7}"') > local.indexOf("pnpm test:e2e\n"), "--full stamps last");
  // FLOW-813: the fast gate runs the e2e specs that reach the change before it stamps.
  const picked = local.indexOf('FLOW_SWEEP_ROUTES="$sweep_routes" pnpm --filter @flow/app exec playwright test --fully-parallel --workers="$e2e_workers" "${e2e_specs[@]}"');
  assert.ok(picked > local.indexOf("pnpm test:storybook\n") && picked < fast);
  // The no-op sweep opens only the routes the change reaches, and the gate names each one.
  const swept = local.indexOf('sweep_out="$(branch_changes "$e2e_base" | sed \'/^$/d\' | node scripts/gate-scope.mjs --sweep)"');
  assert.ok(swept > 0 && swept < local.indexOf("At most FLOW_E2E_MAX specs"));
  assert.ok(local.includes("awk -F'\\t' '{ print \"  \" $1 \" \" $2 \": \" $3 }' <<<\"$sweep_out\""));
  // A warm instance skips the reset only when the last reset here applied this tree's migrations,
  // seed and config, the change leaves the database alone, and no reached spec reads it; it says so.
  assert.ok(local.includes("[[ -n \"$db_reset\" ]] || return 0"));
  assert.ok(local.includes('elif (( db_change )); then db_reset="this change touches the database"'));
  assert.ok(local.includes('if grep -q FLOW_E2E_SUPABASE "${readers[@]}" 2>/dev/null; then db_readers+=("$spec"); fi'));
  assert.ok(local.includes("keeping it without a reset."));
  assert.match(local, /--full\) full=1 ;;/);
  // The scoped vitest runs (unit and storybook) follow scripts/storybook-stories.mjs's relatedRun.
  assert.ok(local.includes('| node scripts/storybook-stories.mjs --related-run --base "$pr_fork")" == related ]]\n}'));
  assert.ok(local.includes('  related_ok || return 1\n'));
  // Lint the changed files and their importers; build only when the change reaches the built app.
  assert.ok(local.includes('scope="$(git diff --name-status "$pr_fork" HEAD | node scripts/gate-scope.mjs --lint)"'));
  assert.ok(local.includes("xargs -d '\\n' pnpm exec eslint --no-warn-ignored <<<\"$scope\""));
  assert.ok(local.includes('-- "${app_inputs[@]}" | node scripts/gate-scope.mjs --build)" == skip ]]'));
  assert.ok(local.includes('pnpm exec tsc --noEmit -p scripts/tsconfig.json --incremental --tsBuildInfoFile "$info/scripts.tsbuildinfo"'));
  assert.ok(local.includes('--project "$project" --changed "$base" --passWithNoTests "${args[@]}"'));
  // The jsdom unit tests run on one worker per core; the Storybook browser tests keep vitest's default.
  assert.ok(local.includes('[[ "$project" != unit ]] || args+=(--maxWorkers="$(nproc)")'));
  // The same-patch skip holds only when main left the database surface alone since the marked fork;
  // otherwise the gate runs, and a database branch runs every pgTAP file.
  assert.ok(local.includes('mark_green "patch-$patch_id" "$pr_fork"'));
  const skip = local.indexOf('risk_out="$(node scripts/gate-base-risk.mjs "$(mark_fork "patch-$patch_id")" "$pr_fork")" && {');
  assert.ok(skip > 0 && skip < local.indexOf('mode="same patch"'));
  assert.ok(local.includes("if (( base_risk )) && base_area database; then db_specs=(supabase/tests/database); fi"));
  // Only the phases main's risky areas reach run again: no lint, Storybook or smoke.
  const only = local.indexOf("if (( base_only )); then\n  # Lint reads only");
  assert.ok(only > 0 && only < local.indexOf('run_parts "$lint_key=lint" static unit'));
  assert.ok(local.includes('if (( base_only )); then\n    echo "local-ci: Storybook smoke skipped (base risk only)."'));
  // FLOW-813: --full and FLOW_LOCAL_CI_NO_SKIP never skip a part.
  assert.ok(local.includes('if (( full )) || [[ -n "${FLOW_LOCAL_CI_NO_SKIP:-}" ]]; then skips=0; fi'));
  assert.match(local, /green\(\) \{\n  \(\( skips \)\) && /);
  const hook = readFileSync(new URL("../.githooks/pre-push", import.meta.url), "utf8");
  assert.match(hook, /bash "\$root\/scripts\/local-ci\.sh" <\/dev\/null/);
  assert.match(hook, /bash "\$root\/scripts\/local-ci\.sh" --full <\/dev\/null/);
  assert.match(hook, /bash "\$root\/scripts\/local-ci\.sh" --part quick <\/dev\/null/);
  const install = readFileSync(new URL("./cloud-agent-install.sh", import.meta.url), "utf8");
  assert.match(install, /git config core\.hooksPath \.githooks\n/);
});

test("the gate seeds the edge runtime's npm cache and waits for a local Supabase that is still starting", () => {
  const local = readFileSync(new URL("./local-ci.sh", import.meta.url), "utf8");
  const install = readFileSync(new URL("./cloud-agent-install.sh", import.meta.url), "utf8");
  const seed = readFileSync(new URL("./seed-edge-cache.sh", import.meta.url), "utf8");
  // Every flow-mcp smoke runs after edge_ready, which seeds the cache when the function is not up.
  const smokes = local.split("\n").flatMap((line, index, lines) =>
    line.trim() === "bash scripts/mcp-function-smoke.sh" ? [lines[index - 1].trim()] : []);
  assert.deepEqual(smokes, ["edge_ready", "edge_ready"]);
  const parts = readFileSync(new URL("./local-ci-parts.sh", import.meta.url), "utf8");
  assert.match(parts, /edge_ready\(\) \{[\s\S]*?bash scripts\/seed-edge-cache\.sh/);
  assert.match(install, /bash scripts\/seed-edge-cache\.sh \|\|/);
  // Caching must not rewrite the functions' deno.lock files, or local-ci refuses the dirty tree.
  assert.match(seed, /deno cache --quiet --no-lock /);
  // A failed first reset or start waits for the database, then tries once more.
  const retry = local.indexOf("if ! up; then");
  assert.ok(retry > 0 && local.indexOf("{{.State.Health.Status}}", retry) > retry && local.indexOf("up || rc=$?", retry) > retry);
});

test("the PR-equivalent Storybook path runs the light project only, as local-ci-parts does (FLOW-834)", () => {
  const local = readFileSync(new URL("./local-ci.sh", import.meta.url), "utf8");
  const parts = readFileSync(new URL("./local-ci-parts.sh", import.meta.url), "utf8");
  const skipPath = local.slice(local.indexOf('elif (( skips )); then\n  app_tests storybook\n'));
  assert.ok(skipPath.startsWith('elif (( skips )); then\n  app_tests storybook\nelse\n'));
  assert.ok(!local.includes("storybook-dark"), "the dark pass runs on main only, through pnpm test:storybook in ci.yml");
  assert.ok(parts.includes("vitest_project storybook \"$base\" \"$shard\""));
});

test("the gate treats design images as docs and asks storybook-stories.mjs whether the build changed", () => {
  const local = readFileSync(new URL("./local-ci.sh", import.meta.url), "utf8");
  const pattern = local.match(/^docs_files='([^']+)'$/m)?.[1];
  assert.ok(pattern, "docs_files is one quoted ERE");
  const docsOnly = (files) => files.every((file) => new RegExp(pattern).test(file));
  assert.equal(docsOnly(["design/screens/14-settings-light.png", "design/logo/icon/a.svg", "docs/x.md", "README.md"]), true);
  assert.equal(docsOnly(["design/screens/a.png", "design/system/implementation-tokens.css"]), false);
  assert.equal(docsOnly(["design/screens/a.png", "app/src/a.tsx"]), false);
  assert.ok(local.includes('! grep -qvE "$docs_files" <<<"$pr_files"; then kind=docs'));
  assert.ok(local.includes('! grep -qvE "$docs_files" <<<"$pr_files"; then\n  mode="docs"'));
  assert.ok(local.includes('setup="$(node scripts/storybook-stories.mjs --setup --base "$base" <<<"$changed")"\n    if [[ "$setup" != yes* ]]; then'));
  assert.ok(local.includes('${base:+--base "$base"} <<<"$changed" >"$scope"'));
});

test("a later push runs the vitest tests reached since the branch's last green push, never below the fork", () => {
  const local = readFileSync(new URL("./local-ci.sh", import.meta.url), "utf8");
  const fn = local.slice(local.indexOf("changed_base() {"), local.indexOf("\n}\n", local.indexOf("changed_base() {")));
  assert.match(fn, /\[\[ "\$commit" != "\$pr_fork" \]\] \|\| break/);
  assert.ok(fn.includes('has_mark "tree-$1-$tree" && git merge-base --is-ancestor "$pr_fork" "$commit"'));
  assert.ok(local.includes('base="$(changed_base "$project")"'));
  assert.ok(local.includes('mark_green "tree-$project-$head_tree"'));
});

test("the gate starts containerd then dockerd and fails, never skips, when a change needs Docker and it won't start", () => {
  const local = readFileSync(new URL("./local-ci.sh", import.meta.url), "utf8")
    + readFileSync(new URL("./local-ci-docker.sh", import.meta.url), "utf8");
  assert.ok(local.includes('(detach sudo -n containerd >/tmp/flow-containerd.log 2>&1 &)'));
  assert.ok(local.includes('(detach sudo -n dockerd --containerd="$sock" >/tmp/flow-dockerd.log 2>&1 &)'));
  // A stale socket from an earlier containerd doesn't count as one serving, and a dockerd that
  // exited before containerd was ready gets one more start.
  assert.match(local, /if ! pgrep -x containerd >\/dev\/null 2>&1; then\n\s*\(detach sudo -n containerd/);
  assert.ok(local.includes('grep -q "containerd successfully booted" /tmp/flow-containerd.log'));
  assert.match(local, /if \[\[ -z \$retried \]\] && \(\( i >= 5 \)\) && ! pgrep -x dockerd[\s\S]*?start_dockerd/);
  assert.match(local, /if ! start_docker; then[\s\S]*?Nothing is left to main\.[\s\S]*?exit 1\n  else/);
  assert.doesNotMatch(local, /Docker is not running, so the e2e specs/);
  assert.ok(local.includes("skipping them: ${e2e_specs[*]}"));
});

// A fixture gate that sources the guard as local-ci.sh does: "clean" passes with nothing left,
// "orphan" leaves a process behind and passes, "budget" runs past a 1-second Storybook budget, "hang" waits for a signal.
function guardFixture() {
  const dir = mkdtempSync(join(tmpdir(), "flow-guard-"));
  const script = join(dir, "gate.sh");
  writeFileSync(script, `#!/usr/bin/env bash
set -euo pipefail
full=0
source ${JSON.stringify(new URL("./local-ci-guard.sh", import.meta.url).pathname)}
guard_session "$@"
started="$(date +%s)"
log_time() { local rc=$?; echo "rc=$(guard_exit_rc "$rc")" >"${dir}/log"; }
trap log_time EXIT
case "$1" in
  clean) phase "passed" ;;
  orphan) (sleep 300 >/dev/null 2>&1 & echo $! >"${dir}/pid"); phase "passed" ;;
  budget) budgets[storybook]=1; phase "check: Storybook"; sleep 300 & echo $! >"${dir}/pid"; wait ;;
  hang) sleep 300 & echo $! >"${dir}/pid"; wait ;;
esac
`);
  return { dir, script };
}
const alive = (pid) => {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
};

test("the gate stops what it left running when it passes", { skip: !existsSync("/usr/bin/setsid") }, () => {
  const { dir, script } = guardFixture();
  try {
    const out = execFileSync("bash", [script, "orphan"], { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
    assert.match(out, /== local-ci: passed/);
    assert.equal(alive(Number(readFileSync(join(dir, "pid"), "utf8"))), false);
    assert.equal(readFileSync(join(dir, "log"), "utf8"), "rc=0\n");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("a gate that leaves nothing running passes", { skip: !existsSync("/usr/bin/setsid") }, () => {
  const { dir, script } = guardFixture();
  try {
    execFileSync("bash", [script, "clean"], { stdio: "ignore" });
    assert.equal(readFileSync(join(dir, "log"), "utf8"), "rc=0\n");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("a phase past its budget stops the gate with the phase's name and fails", { skip: !existsSync("/usr/bin/setsid") }, () => {
  const { dir, script } = guardFixture();
  try {
    const begun = Date.now();
    let failed;
    try {
      execFileSync("bash", [script, "budget"], { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
    } catch (error) {
      failed = error;
    }
    assert.ok(failed, "the gate fails");
    assert.notEqual(failed.status, 0);
    assert.match(failed.stderr, /the "check: Storybook" phase ran past its 1s budget; stopping the gate/);
    assert.ok(Date.now() - begun < 20_000);
    assert.equal(alive(Number(readFileSync(join(dir, "pid"), "utf8"))), false);
    assert.equal(readFileSync(join(dir, "log"), "utf8"), "rc=124\n");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("a gate stopped by a signal stops its whole group and logs a failure", { skip: !existsSync("/usr/bin/setsid") }, async () => {
  const { spawn } = await import("node:child_process");
  const { dir, script } = guardFixture();
  try {
    const child = spawn("bash", [script, "hang"], { stdio: "ignore" });
    const pidFile = join(dir, "pid");
    for (let i = 0; i < 100 && !existsSync(pidFile); i++) await new Promise((done) => setTimeout(done, 50));
    const pid = Number(readFileSync(pidFile, "utf8"));
    assert.equal(alive(pid), true);
    const code = await new Promise((done) => {
      child.on("exit", (status) => done(status));
      child.kill("SIGTERM");
    });
    assert.equal(code, 143);
    assert.equal(alive(pid), false);
    assert.equal(readFileSync(join(dir, "log"), "utf8"), "rc=143\n");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("local-ci.sh sources the guard first, and Docker's daemons start outside the gate's group", () => {
  const local = readFileSync(new URL("./local-ci.sh", import.meta.url), "utf8");
  const guard = readFileSync(new URL("./local-ci-guard.sh", import.meta.url), "utf8");
  const guardAt = local.indexOf('source "$(dirname "$0")/local-ci-guard.sh"\nguard_session "${args[@]}"\n');
  assert.ok(guardAt >= 0);
  assert.ok(guardAt < local.indexOf('cd "$root"'));
  assert.ok(local.includes('rc="$(guard_exit_rc "$rc")"'));
  const docker = readFileSync(new URL("./local-ci-docker.sh", import.meta.url), "utf8");
  assert.ok(local.indexOf('source "$(dirname "$0")/local-ci-docker.sh"') > local.indexOf('source "$(dirname "$0")/local-ci-guard.sh"'));
  assert.equal([...(local + docker).matchAll(/\(sudo -n (dockerd|containerd)/g)].length, 0);
  assert.equal([...docker.matchAll(/\(detach sudo -n (dockerd|containerd)/g)].length, 3);
  assert.match(guard, /declare -A budgets=\(\[quick\]=20 \[storybook\]=\d+ \[storybook-smoke\]=\d+ \[e2e\]=/);
  assert.match(guard, /setsid bash "\$0" "\$@" <&0 &/);
});

test("the gate runs a changed screen's specs first under a cap of 8, then the page-speed specs it reaches", () => {
  const local = readFileSync(new URL("./local-ci.sh", import.meta.url), "utf8");
  assert.ok(local.includes('route_specs="$(branch_changes "$e2e_base" | sed \'/^$/d\' | node scripts/e2e-specs.mjs --routes)"'));
  assert.ok(local.includes('mapfile -t perf_specs < <(branch_changes "$e2e_base" | sed \'/^$/d\' | node scripts/e2e-specs.mjs --perf)'));
  assert.ok(local.includes('e2e_max="${FLOW_E2E_MAX:-$([[ -n "$route_specs" ]] && echo 8 || echo 6)}"'));
  // Own specs, then the screen's, then the rest, before the cap cuts.
  const own = local.indexOf('printf \'%s\\n\' "${e2e_specs[@]}" | grep -Fxf <(echo "$own") || true');
  const screen = local.indexOf('grep -vFxf <(echo "$own") | grep -Fxf <(echo "$route_specs") || true');
  const rest = local.indexOf('grep -vFxf <(echo "$own"; echo "$route_specs") || true');
  assert.ok(own > 0 && own < screen && screen < rest && rest < local.indexOf('e2e_specs=("${e2e_specs[@]:0:$e2e_max}")'));
  // Perf runs alone after the e2e specs, fails the gate like any step, and before the e2e mark.
  const perf = local.indexOf('pnpm --filter @flow/app exec playwright test -c playwright.perf.config.ts "${perf_specs[@]}"');
  const e2e = local.indexOf('pnpm --filter @flow/app exec playwright test --fully-parallel --workers="$e2e_workers" "${e2e_specs[@]}"');
  assert.ok(e2e > 0 && perf > e2e && perf < local.indexOf('(( e2e_left )) || mark_green "tree-e2e-$head_tree"'));
  assert.ok(local.includes('phase "perf: ${#perf_specs[@]} page-speed specs on the pages this change reaches"'));
});

// FLOW-832: the function's text, from its header line to the closing brace at column 0.
function functionBody(text, name) {
  const start = text.indexOf(`${name}() {`);
  assert.ok(start >= 0, name);
  return text.slice(start, text.indexOf("\n}\n", start) + 3);
}

test("pr.yml checks every push to a PR before its merge: pinned actions, no secrets, and an aggregate that fails on a failed job", () => {
  assert.match(pr, /\non:\n {2}pull_request:\n {4}branches:\n {6}- main\n {4}types: \[opened, synchronize, reopened, ready_for_review\]\n {2}workflow_dispatch:\n/);
  assert.equal(pr.includes("push:"), false);
  assert.match(pr, /\npermissions:\n {2}contents: read\n/);
  // FLOW-877: a manual run on a branch named like a pull request's number is in a group of its own.
  assert.ok(pr.includes("\nconcurrency:\n  group: ${{ github.event.pull_request.number && format('pr-n{0}', github.event.pull_request.number) || format('pr-b-{0}', github.ref_name) }}\n  cancel-in-progress: true\n"));
  assert.equal(pr.includes("secrets."), false, "no secret reaches a pull request");
  assert.equal(pr.includes("continue-on-error"), false);
  assert.deepEqual(usesProblems(pr), []);
  for (const name of ["changes", "static", "types", "tests", "db", "pr"]) {
    assert.match(jobIn(pr, name), /timeout-minutes: \d+\n/, name);
  }
  // Each job that runs the gate checks out its history and fetches main, which the gate compares against.
  for (const name of ["changes", "static", "types", "tests", "db"]) {
    const body = jobIn(pr, name);
    assert.match(body, /uses: actions\/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1 # v7\.0\.1\n {8}with:\n {10}fetch-depth: 0\n/, name);
    assert.ok(body.indexOf("actions/checkout") < body.indexOf("git fetch --no-tags origin main"), name);
  }
  // FLOW-835: the PR jobs set setup-node's cache off, so no job waits on a cache save in its post-step, and the
  // runner jobs restore main's pnpm store read-only, keyed on pnpm-lock.yaml. Only ci.yml saves the store.
  for (const name of ["static", "types", "tests", "db"]) {
    const body = jobIn(pr, name);
    assert.equal(body.includes("cache: pnpm"), false, `${name} saves no cache`);
  }
  for (const name of ["static", "types", "db"]) {
    const body = jobIn(pr, name);
    assert.match(body, /uses: pnpm\/action-setup@73e46992e05b19abd31f2f3c20e0e7370d762115 # v6\.1\.1\n {8}with:\n {10}version: 10\.33\.3\n/, name);
    assert.match(body, /uses: actions\/setup-node@949feb2413d6458794dcd2491c4babbbce0c15c1 # v7\.1\.0\n {8}with:\n {10}node-version: 26\n/, name);
    assert.ok(body.includes("run: echo \"path=$(pnpm store path --silent)\" >> \"$GITHUB_OUTPUT\"\n"), name);
    assert.match(body, /uses: actions\/cache\/restore@55cc8345863c7cc4c66a329aec7e433d2d1c52a9 # v6\.1\.0\n {8}with:\n {10}path: \$\{\{ steps\.pnpm-store\.outputs\.path \}\}\n {10}key: node-cache-Linux-x64-pnpm-\$\{\{ hashFiles\('\*\*\/pnpm-lock\.yaml'\) \}\}\n {10}restore-keys: node-cache-Linux-x64-pnpm-\n/, name);
    assert.ok(body.indexOf("actions/setup-node") < body.indexOf("pnpm store path"), name);
    assert.ok(body.indexOf("pnpm store path") < body.indexOf("actions/cache/restore"), name);
  }
  assert.equal(pr.includes("actions/cache@"), false, "PR jobs never save a cache");
  // The e2e shards skip the browser install when the browsers came from the cache exactly.
  const e2e = jobIn(pr, "e2e");
  assert.match(e2e, /uses: actions\/cache\/restore@55cc8345863c7cc4c66a329aec7e433d2d1c52a9 # v6\.1\.0\n {8}with:\n {10}path: ~\/\.cache\/ms-playwright\n/);
  assert.ok(e2e.includes("      - name: Restore Playwright browsers\n        id: playwright-cache\n"));
  assert.ok(e2e.includes("      - name: Restore Playwright system packages\n        id: apt-cache\n"));
  assert.match(e2e, /      - name: Install Playwright browsers\n        if: steps\.playwright-cache\.outputs\.cache-hit != 'true'\n/);
  assert.equal((e2e.match(/if: steps\.playwright-cache/g) ?? []).length, 1);
  // The static slice and the db slice run deno (the flow-mcp tests, the edge-function check, the edge seed).
  assert.match(jobIn(pr, "static"), /denoland\/setup-deno@22d081ff2d3a40755e97629de92e3bcbfa7cf2ed # v2\.0\.5/);
  assert.match(jobIn(pr, "db"), /denoland\/setup-deno@22d081ff2d3a40755e97629de92e3bcbfa7cf2ed # v2\.0\.5/);
  assert.match(jobIn(pr, "db"), /supabase\/setup-cli@689adcfb80d947100a1eab127289b97d1fb07b13 # v3\.2\.0\n {8}with:\n {10}version: 2\.118\.0\n/);

  const staticJob = jobIn(pr, "static");
  assert.ok(staticJob.includes("run: bash scripts/local-ci.sh --part static"));
  // FLOW-835: the typecheck and the unused-code and CSS checks run in their own job, beside static.
  assert.equal(staticJob.includes("--part types"), false);
  assert.ok(jobIn(pr, "types").includes("run: bash scripts/local-ci.sh --part types"));

  // Tests: six shards in the Playwright image of the version app/package.json pins, so no browser install.
  const tests = jobIn(pr, "tests");
  assert.match(tests, /shard: \[1, 2, 3, 4, 5, 6\]\n/);
  // The container missed main's store cache, so the shards restore none and look up no store path.
  assert.equal(tests.includes("actions/cache/restore"), false);
  assert.equal(tests.includes("pnpm store path"), false);
  assert.match(tests, /fail-fast: false\n/);
  assert.ok(tests.includes(`image: mcr.microsoft.com/playwright:v${playwrightVersion}-noble@sha256:`));
  // FLOW-877: the image is pinned by its digest, not only by its tag.
  assert.match(tests, /image: mcr\.microsoft\.com\/playwright:v[0-9.]+-noble@sha256:[0-9a-f]{64}\n/);
  assert.ok(tests.includes("run: bash scripts/local-ci.sh --part tests --shard ${{ matrix.shard }}/6"));
  assert.equal(tests.includes("playwright install"), false);
  // The container runs as root on a checkout the runner owns: the workspace is marked safe before the fetch.
  const containerSteps = tests.slice(tests.indexOf("Mark the workspace safe"));
  assert.ok(containerSteps.indexOf("safe.directory") < containerSteps.indexOf("git fetch --no-tags origin main"));
  assert.match(tests, /Mark the workspace safe and fetch main\n {8}shell: bash\n/);

  // Database: only when the diff touches supabase/, and Supabase starts without the services the checks don't use.
  const db = jobIn(pr, "db");
  assert.match(db, /needs: \[changes\]\n {4}if: needs\.changes\.outputs\.db == 'true'\n/);
  const excluded = /ci-supabase-start\.sh -x ([^\n]+)\n/.exec(db)?.[1]?.split(",") ?? [];
  assert.ok(excluded.length > 0, "supabase start excludes services");
  for (const kept of ["kong", "postgrest", "gotrue", "edge-runtime", "postgres"]) {
    assert.equal(excluded.includes(kept), false, kept);
  }
  assert.ok(db.includes("run: bash scripts/local-ci.sh --part db"));

  // The check a merge waits for: every job it needs passed, or db was skipped because the diff does not touch it.
  const aggregate = jobIn(pr, "pr");
  assert.match(aggregate, /needs: \[changes, static, types, tests, e2e, db\]\n {4}if: always\(\)\n/);
  assert.match(aggregate, /test "\$CHANGES" = success\n/);
  assert.match(aggregate, /test "\$STATIC" = success\n/);
  assert.match(aggregate, /test "\$TYPES" = success\n/);
  assert.match(aggregate, /test "\$TESTS" = success\n/);
  assert.match(aggregate, /test "\$DB" = success\n/);
  assert.match(aggregate, /test "\$DB" = skipped\n/);
  // A docs-only diff skips types and tests, and only then; static runs on every diff (backlog-index reads docs/backlog).
  assert.match(jobIn(pr, "changes"), /if \[ -n "\$files" \] && ! grep -qvE '[^']+' <<<"\$files"; then\n {12}echo "docs=true"/);
  assert.match(jobIn(pr, "types"), /needs: \[changes\]\n {4}if: needs\.changes\.outputs\.docs != 'true'\n/);
  // The e2e run covers the shared packages and the database files the app loads, not only app/ and the root config.
  assert.ok(jobIn(pr, "changes").includes("|packages/|supabase/(migrations|seed|functions)/)' <<<\"$files\"; then"));
  assert.match(jobIn(pr, "tests"), /needs: \[changes\]\n {4}if: needs\.changes\.outputs\.docs != 'true'\n/);
  assert.equal(/needs: \[changes\]\n {4}if: needs\.changes\.outputs\.docs/.test(jobIn(pr, "static")), false);
  assert.match(aggregate, /if \[ "\$DOCS" = true \]; then\n {12}test "\$TYPES" = skipped\n {12}test "\$TESTS" = skipped\n/);
  assert.match(aggregate, /DOCS: \$\{\{ needs\.changes\.outputs\.docs \}\}\n/);
  assert.equal(aggregate.includes("|| true"), false);
});

// FLOW-855: the pr check's path rules must not call a file harmless that the build or the deploy reads.
test("the pr check's docs and e2e rules cover every file the app ships", () => {
  const pr = readFileSync(new URL("../.github/workflows/pr.yml", import.meta.url), "utf8");
  const ui = pr.match(/if grep -Eq '([^']+)' <<<"\$files"; then\n {12}echo "ui=true"/)?.[1];
  const docs = pr.match(/! grep -qvE '([^']+)' <<<"\$files"; then\n {12}echo "docs=true"/)?.[1];
  assert.ok(ui && docs, "pr.yml has one ui rule and one docs rule");
  const local = readFileSync(new URL("./local-ci.sh", import.meta.url), "utf8");
  assert.equal(docs, local.match(/^docs_files='([^']+)'$/m)?.[1], "pr.yml and local-ci.sh share one docs rule");
  const isDocs = (file) => new RegExp(docs).test(file);
  const isUi = (file) => new RegExp(ui).test(file);
  // The app imports the design system's CSS, so it is code, and the e2e run covers it.
  assert.equal(isDocs("design/system/implementation-tokens.css"), false);
  assert.equal(isDocs("design/screens/a.png"), true);
  for (const file of [
    "design/system/implementation-tokens.css",
    "app/public/push-sw.js",
    "app/public/_headers",
    "app/public/_redirects",
    "app/index.html",
    "app/library-aliases.ts",
    "app/src/a.tsx",
  ]) {
    assert.equal(isUi(file), true, `${file} runs the e2e job`);
  }
  for (const file of ["docs/x.md", "scripts/a.mjs", "design/screens/a.png", "design/system/implementation-guide.md"]) {
    assert.equal(isUi(file), false, `${file} skips the e2e job`);
  }
  assert.equal(isDocs("design/system/implementation-guide.md"), true);
  // The shell conditions as the job runs them, on newline-separated diffs.
  const run = (condition, files) =>
    execFileSync("bash", ["-c", `files="$1"; if ${condition}; then echo yes; else echo no; fi`, "_", files], { encoding: "utf8" }).trim();
  const docsIf = `[ -n "$files" ] && ! grep -qvE '${docs}' <<<"$files"`;
  const uiIf = `grep -Eq '${ui}' <<<"$files"`;
  assert.equal(run(docsIf, ""), "no", "an empty diff is not docs-only");
  assert.equal(run(docsIf, "docs/a.md\ndesign/screens/a.png"), "yes");
  assert.equal(run(docsIf, "docs/a.md\ndesign/system/implementation-tokens.css"), "no");
  assert.equal(run(uiIf, "docs/a.md\napp/public/_headers"), "yes");
  assert.equal(run(uiIf, "docs/a.md\nscripts/a.mjs"), "no");
});

test("main runs the full suite on every push and deploys only when the plan's batch rule says so", () => {
  assert.match(job("plan"), /\n {4}outputs:\n {6}run: \$\{\{ steps\.plan\.outputs\.run \}\}\n {6}deploy: \$\{\{ steps\.plan\.outputs\.deploy \}\}\n/);
  const plan = readFileSync(new URL("./ci-deploy-plan.sh", import.meta.url), "utf8");
  // Every run tests; the deploy flag is the batch rule's answer.
  assert.ok(plan.includes("printf 'run=true\\ndeploy=%s\\n' \"$1\" >> \"$out\""));
  assert.match(job("deploy"), /if: needs\.plan\.outputs\.deploy == 'true' && github\.ref == 'refs\/heads\/main'\n/);
  assert.equal(ci.includes("needs.plan.outputs.deploy"), true);
});

test("the pre-push hook runs the quick slice, and FLOW_LOCAL_CI picks the default or the full gate", () => {
  const hook = readFileSync(new URL("../.githooks/pre-push", import.meta.url), "utf8");
  assert.ok(hook.includes(`  case "\${FLOW_LOCAL_CI:-}" in
    full) bash "$root/scripts/local-ci.sh" --full </dev/null ;;
    default) bash "$root/scripts/local-ci.sh" </dev/null ;;
    *) bash "$root/scripts/local-ci.sh" --part quick </dev/null ;;
  esac`));
});

test("the --part slices: quick lints only, static and tests and db run the scoped checks, and no slice marks or stamps", () => {
  const local = readFileSync(new URL("./local-ci.sh", import.meta.url), "utf8");
  const parts = readFileSync(new URL("./local-ci-parts.sh", import.meta.url), "utf8");
  const guard = readFileSync(new URL("./local-ci-guard.sh", import.meta.url), "utf8");
  // The options: one slice, --shard only with tests, and never with --full.
  assert.ok(local.includes('--part) [[ -n "${2:-}" ]] || usage; slice="$2"; shift ;;'));
  assert.ok(local.includes('--shard) [[ -n "${2:-}" ]] || usage; shard="$2"; shift ;;'));
  assert.ok(local.includes('[[ "$slice" != tests ]]'));
  assert.ok(local.includes('if (( full )) && [[ -n "$slice" ]]; then usage; fi'));
  assert.ok(local.includes('source "$(dirname "$0")/local-ci-parts.sh"\nif [[ -n "$slice" ]]; then\n  run_part\n  exit 0\nfi'));

  // quick: the scoped lint with eslint's cache, nothing else; its whole run has a 20 s budget.
  const quick = functionBody(parts, "slice_quick");
  // quick lints the files the branch changes, not the files that import them: no lint_part, no gate-scope.
  assert.ok(quick.includes('--cache --cache-strategy content'));
  assert.equal(quick.includes("lint_part"), false);
  assert.equal(quick.includes("gate-scope"), false);
  for (const word of ["install", "build", "vitest", "supabase", "docker", "playwright", "migration-ahead"]) {
    assert.equal(quick.includes(word), false, word);
  }
  assert.ok(local.includes('[[ "$slice" != quick ]] || phase "quick: fetch main, migration order and the scoped lint"'));
  assert.ok(parts.includes('echo "local-ci: quick check passed; the PR check runs the rest."'));
  assert.match(guard, /\[quick\]=20/);
  assert.ok(guard.includes('"quick:"*) echo quick ;;'));

  // A slice installs only when pnpm-lock.yaml changed since the last install here.
  assert.ok(local.includes('if [[ -n "$slice" && -d node_modules && "$(cat "$cache/installed-lock" 2>/dev/null)" == "$lock_sum" ]]; then'));

  // static: the edge functions only when supabase/functions changed. The typecheck is its own slice (types, FLOW-835).
  const staticSlice = functionBody(parts, "slice_static");
  // The importer walk runs here, so the PR check covers every file a change reaches.
  assert.ok(staticSlice.includes("lint_part"));
  assert.ok(staticSlice.includes("grep -q '^supabase/functions/' <<<\"$pr_files\""));
  assert.equal(staticSlice.includes("typecheck_part"), false);
  assert.ok(functionBody(parts, "slice_types").includes("typecheck_part"));
  assert.ok(parts.includes('    types)\n      phase "types:'));
  // The connector tests read the fixture secret, which PR runs lack: the static slice runs them only when CI is unset.
  assert.ok(staticSlice.includes('if [[ -z "${CI:-}" ]]; then pnpm test:connectors; fi'));
  assert.equal(staticSlice.includes("check-deny-list"), false);
  // The Playwright image carries the browsers in CI, so the tests slice installs them only for a local run.
  assert.ok(functionBody(parts, "slice_tests").includes('if [[ -z "${CI:-}" ]]; then pnpm --filter @flow/app exec playwright install chromium; fi'));
  assert.ok(functionBody(parts, "typecheck_part").includes("node scripts/check-unused-app-code.mjs"));

  // The scripts suite runs in the static slice on a plain runner, only when scripts/ changed, and not in the tests slice.
  assert.ok(staticSlice.includes("node --test scripts/*.test.mjs"));
  assert.ok(staticSlice.includes("grep -q '^scripts/' <<<\"$pr_files\""));
  assert.equal(functionBody(parts, "slice_tests").includes("scripts/*.test.mjs"), false);

  // tests: vitest gets the shard.
  assert.ok(parts.includes('[[ -z "$shard" ]] || args+=(--shard "$shard")'));

  // db: only when the diff touches supabase/.
  const db = functionBody(parts, "slice_db");
  assert.ok(db.includes("grep -q '^supabase/' <<<\"$pr_files\""));
  assert.ok(db.includes("bash scripts/mcp-function-smoke.sh"));
  assert.ok(db.includes("bash scripts/check-db-types.sh"));

  // A slice logs its gate-times line (the EXIT trap is set before the slice dispatch) and writes no pass stamp.
  assert.ok(local.indexOf("trap log_time EXIT") >= 0);
  assert.ok(local.indexOf("trap log_time EXIT") < local.indexOf('source "$(dirname "$0")/local-ci-parts.sh"'));
  assert.equal(functionBody(local, "log_time").includes("slice"), false);
  // A slice keeps no marks and writes no stamp: only the default run records a pass.
  assert.equal(parts.includes("mark_green"), false);
  assert.equal(parts.includes("flow-local-ci"), false);
});
