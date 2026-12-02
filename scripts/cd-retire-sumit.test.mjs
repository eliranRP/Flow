// FLOW-1391: cd-retire-sumit.sh deletes the SUMIT functions and SUMIT_KEK only where a whole table cell
// names them, leaves every other function and secret (look-alike names too), does nothing once they are
// gone, and stops when the function list does not show Mercury's.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { chmodSync, existsSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const script = path.join(path.dirname(fileURLToPath(import.meta.url)), "cd-retire-sumit.sh");

// The CLI's table rows: "   ID | NAME | SLUG | STATUS" and "   NAME | DIGEST".
function run(functions, secrets) {
  const dir = mkdtempSync(path.join(tmpdir(), "retire-sumit-"));
  const log = path.join(dir, "calls.log");
  const fake = path.join(dir, "supabase");
  const fnRows = functions.map((f) => `"   ${f}-id | ${f} | ${f} | ACTIVE "`).join(" ");
  const secretRows = secrets.map((s) => `"   ${s} | abc123 "`).join(" ");
  writeFileSync(fake, `#!/usr/bin/env bash
echo "$*" >> "${log}"
case "$1 $2" in
  "functions list") printf '%s\\n' "   ID | NAME | SLUG | STATUS " ${fnRows} ;;
  "secrets list") printf '%s\\n' "   NAME | DIGEST " ${secretRows} ;;
esac
`);
  chmodSync(fake, 0o755);
  const result = spawnSync("bash", [script], { env: { ...process.env, PATH: `${dir}:${process.env.PATH}` }, encoding: "utf8" });
  const calls = existsSync(log) ? readFileSync(log, "utf8").trim().split("\n").filter((l) => !/ list /.test(l)) : [];
  return { status: result.status, calls };
}

test("deletes the SUMIT functions and key that are deployed, and nothing else", () => {
  const { status, calls } = run(["mercury-sync", "sumit-sync", "sumit-reseal", "flow-mcp"], ["MERCURY_KEK", "SUMIT_KEK"]);
  assert.equal(status, 0);
  assert.deepEqual(calls, [
    "functions delete sumit-sync --project-ref sxqpnetmtufkzowutduq",
    "functions delete sumit-reseal --project-ref sxqpnetmtufkzowutduq",
    "secrets unset SUMIT_KEK --project-ref sxqpnetmtufkzowutduq",
  ]);
});

test("look-alike names are left alone", () => {
  const { status, calls } = run(
    ["mercury-sync", "sumit-sync2", "sumit-sync_old", "sumit-sync.v2", "sumit-sync-old", "old-sumit-connect"],
    ["SUMIT_KEK2", "OLD_SUMIT_KEK", "SUMIT_KEK_OLD"],
  );
  assert.equal(status, 0);
  assert.deepEqual(calls, []);
});

test("does nothing once SUMIT is gone", () => {
  const { status, calls } = run(["mercury-sync", "mercury-connect", "flow-mcp"], ["MERCURY_KEK"]);
  assert.equal(status, 0);
  assert.deepEqual(calls, []);
});

test("stops, deleting nothing, when the function list does not show mercury-sync", () => {
  const { status, calls } = run([], ["SUMIT_KEK"]);
  assert.notEqual(status, 0);
  assert.deepEqual(calls, []);
});
