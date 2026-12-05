// FLOW-867: every edge function's imports come from a registry with integrity in a frozen lock, not
// from a URL whose transitive modules the lock does not hash.
import assert from "node:assert/strict";
import { readdirSync, readFileSync, existsSync } from "node:fs";
import { dirname, join } from "node:path";
import test from "node:test";

const functions = new URL("../supabase/functions/", import.meta.url);
const configs = readdirSync(functions, { recursive: true })
  .filter((file) => /(^|\/)(deno|import_map)\.json$/.test(file) && !file.includes("node_modules"))
  .map((file) => ({ file, json: JSON.parse(readFileSync(new URL(file, functions), "utf8")) }));

// The maps an import can come from: `imports`, and the per-path maps under `scopes`.
const maps = ({ json }) => [json.imports ?? {}, ...Object.values(json.scopes ?? {})];

test("the edge functions have configs to check", () => {
  assert.ok(configs.some(({ file }) => file === "mercury-sync/deno.json"));
});

test("no edge function imports from a URL", () => {
  for (const config of configs) {
    for (const map of maps(config)) {
      for (const [name, target] of Object.entries(map)) {
        assert.match(target, /^(npm|jsr):[^@]*@?[^@]+@\d+\.\d+\.\d+$/, `${config.file}: ${name} -> ${target}`);
      }
    }
  }
});

test("a directory that maps imports reads a frozen lock beside its deno.json", () => {
  const dirs = new Set(
    configs.filter((config) => maps(config).some((map) => Object.keys(map).length > 0)).map(({ file }) => dirname(file)),
  );
  for (const dir of dirs) {
    const deno = configs.find(({ file }) => file === join(dir, "deno.json"));
    assert.ok(deno, `${dir}: mapped imports need a deno.json`);
    assert.equal(deno.json.lock?.frozen, true, `${dir}/deno.json: lock.frozen`);
    assert.equal(deno.json.lock?.path, "./deno.lock", `${dir}/deno.json: lock.path`);
    assert.ok(existsSync(new URL(join(dir, "deno.lock"), functions)), `${dir}: deno.lock`);
  }
});
