// FLOW-1391: cd-retire-sumit.sh deletes the SUMIT functions and SUMIT_KEK only where they are still
// deployed, leaves every other function and secret, and does nothing once they are gone.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { chmodSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const script = path.join(path.dirname(fileURLToPath(import.meta.url)), "cd-retire-sumit.sh");

function run(functions, secrets) {
  const dir = mkdtempSync(path.join(tmpdir(), "retire-sumit-"));
  const log = path.join(dir, "calls.log");
  const fake = path.join(dir, "supabase");
  writeFileSync(fake, `#!/usr/bin/env bash
echo "$*" >> "${log}"
case "$1 $2" in
  "functions list") printf '%s\\n' ${functions.map((f) => `"  | ${f} | ACTIVE |"`).join(" ")} ;;
  "secrets list") printf '%s\\n' ${secrets.map((s) => `"  ${s} | digest"`).join(" ")} ;;
esac
`);
  chmodSync(fake, 0o755);
  execFileSync("bash", [script], { env: { ...process.env, PATH: `${dir}:${process.env.PATH}` }, stdio: "pipe" });
  return readFileSync(log, "utf8").trim().split("\n").filter((l) => !/ list /.test(l));
}

test("deletes the SUMIT functions and key that are deployed, and nothing else", () => {
  const calls = run(["mercury-sync", "sumit-sync", "sumit-reseal", "flow-mcp"], ["MERCURY_KEK", "SUMIT_KEK"]);
  assert.deepEqual(calls, [
    "functions delete sumit-sync --project-ref sxqpnetmtufkzowutduq",
    "functions delete sumit-reseal --project-ref sxqpnetmtufkzowutduq",
    "secrets unset SUMIT_KEK --project-ref sxqpnetmtufkzowutduq",
  ]);
});

test("does nothing once SUMIT is gone", () => {
  assert.deepEqual(run(["mercury-sync", "mercury-connect", "flow-mcp"], ["MERCURY_KEK", "SUMIT_KEK_OLD"]), []);
});
