// FLOW-867: every edge function's imports come from a registry with integrity in a frozen lock, not
// from a URL whose transitive modules the lock does not hash.
import assert from "node:assert/strict";
import { readdirSync, readFileSync, existsSync } from "node:fs";
import test from "node:test";

const functions = new URL("../supabase/functions/", import.meta.url);
const configs = readdirSync(functions, { recursive: true })
  .filter((file) => /(^|\/)(deno|import_map)\.json$/.test(file) && !file.includes("node_modules"))
  .map((file) => ({ file, json: JSON.parse(readFileSync(new URL(file, functions), "utf8")) }));

test("the edge functions have configs to check", () => {
  assert.ok(configs.some(({ file }) => file === "mercury-sync/deno.json"));
});

test("no edge function imports from a URL", () => {
  for (const { file, json } of configs) {
    for (const [name, target] of Object.entries(json.imports ?? {})) {
      assert.match(target, /^(npm|jsr):[^@]*@?[^@]+@\d+\.\d+\.\d+$/, `${file}: ${name} -> ${target}`);
    }
  }
});

test("a deno.json that maps imports reads a frozen lock beside it", () => {
  for (const { file, json } of configs.filter(({ file, json }) => file.endsWith("deno.json") && json.imports)) {
    assert.equal(json.lock?.frozen, true, `${file}: lock.frozen`);
    assert.equal(json.lock?.path, "./deno.lock", `${file}: lock.path`);
    assert.ok(existsSync(new URL(file.replace(/deno\.json$/, "deno.lock"), functions)), `${file}: deno.lock`);
  }
});
