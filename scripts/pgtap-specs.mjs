#!/usr/bin/env node
// FLOW-813: the pgTAP files a change reaches. Reads changed paths on stdin and prints the
// supabase/tests/database files to run: each changed test file, and each test that names a
// function, table, view, type or trigger that a changed migration touches; every file when a changed
// migration names none, or the helpers or seed changed. Main runs them all.
// FLOW-1449: also each test that names a function that calls a changed function (a static call graph
// of the migrations, bounded), and, when a migration creates or replaces a function, each test marked
// "-- pgtap: all-functions" (it calls or reads every function).
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

const TESTS = "supabase/tests/database";

const NAME = String.raw`(?:"?\w+"?\.)?"?(\w+)"?`;
const PATTERNS = [
  new RegExp(String.raw`\bfunction\s+(?:if\s+exists\s+)?${NAME}\s*[(;]`, "gi"),
  new RegExp(String.raw`\b(?:table|view|type)\s+(?:if\s+(?:not\s+)?exists\s+)?(?:only\s+)?${NAME}`, "gi"),
  new RegExp(String.raw`\btrigger\s+(?:if\s+exists\s+)?${NAME}`, "gi"),
  // A policy, index or trigger names its table after "on".
  new RegExp(String.raw`\b(?:policy|index|trigger)\b[^;]*?\bon\s+(?:table\s+)?(?:only\s+)?${NAME}`, "gi"),
  // The in-place patch style names its function as 'public.x(...)'::regprocedure.
  new RegExp(String.raw`'(?:\w+\.)?(\w+)\s*\([^']*\)'::regproc`, "gi"),
];
/** Words the patterns also catch that name no object, and anchor_count, the pg_temp patch helper. */
const NOT_NAMES = new Set(["if", "only", "exists", "as", "returns", "on", "public", "private", "language", "anchor_count"]);

/** The function, table, view and trigger names a migration's SQL creates, alters or drops. */
export function namesIn(sql) {
  const names = new Set();
  const text = sql.replace(/--[^\n]*/g, "").replace(/\breturns\s+(?:setof\s+)?(?:table|trigger)\b/gi, "returns");
  for (const pattern of PATTERNS) {
    for (const match of text.matchAll(pattern)) {
      const name = match[1]?.toLowerCase();
      if (name && name.length > 2 && !NOT_NAMES.has(name)) names.add(name);
    }
  }
  return names;
}

/** A test file that checks the whole schema, not one object, carries this line; a migration change runs it. */
const CATALOG_WIDE = /^--\s*pgtap:\s*catalog-wide\b/m;

/** A test file that calls or reads every function carries this line; a migration that creates or replaces a function runs it. */
const ALL_FUNCTIONS = /^--\s*pgtap:\s*all-functions\b/m;
const DEFINES_FUNCTION = /\b(?:create\s+(?:or\s+replace\s+)?function|drop\s+function|alter\s+function)\b|::regproc/i;
/** How many calls away from a changed function a caller still selects its tests. */
export const CALLER_DEPTH = 4;
/** A caller that more than this many test files name (a dispatcher such as mcp_undo, or a read every screen's test
 * calls) is not followed: naming it says almost nothing about reaching the changed function, and it would
 * pull in most of the suite. A changed function that is itself named that often still selects its tests. */
export const HUB_TESTS = 60;

const TAG_OPEN = /\$(\w*)\$/g;
const CREATE_FN = new RegExp(String.raw`\bcreate\s+(?:or\s+replace\s+)?function\s+${NAME}\s*\(`, "gi");
const PATCH_FN = /'(?:\w+\.)?(\w+)\s*\([^']*\)'::regproc\w*/gi;

/** The text of each function a migration defines, by name: the dollar-quoted body of a create, and for the
 * in-place patch style (pg_get_functiondef(...) with replace()) the text that follows the patched name. */
function definitionsIn(sql) {
  const text = sql.replace(/--[^\n]*/g, "");
  const defs = [];
  for (const match of text.matchAll(CREATE_FN)) {
    const name = match[1].toLowerCase();
    TAG_OPEN.lastIndex = match.index + match[0].length;
    const open = TAG_OPEN.exec(text);
    if (!open) continue;
    const close = text.indexOf(open[0], open.index + open[0].length);
    defs.push({ name, body: text.slice(open.index, close < 0 ? text.length : close), replace: true });
  }
  const patches = [...text.matchAll(PATCH_FN)];
  patches.forEach((match, i) => {
    const end = patches[i + 1]?.index ?? text.length;
    defs.push({ name: match[1].toLowerCase(), body: text.slice(match.index, end), replace: false });
  });
  return defs;
}

/** callers.get(f) = the functions whose latest definition mentions a call to f. A create replaces what a
 * function called before; a patch adds the calls in its text. Name-based (schema and overloads are not told apart). */
export function callGraph(migrations) {
  const bodies = new Map();
  for (const [, sql] of migrations) {
    const touched = new Map();
    for (const def of definitionsIn(sql)) {
      const calls = touched.get(def.name) ?? { replace: false, text: "" };
      calls.replace ||= def.replace;
      calls.text += `\n${def.body}`;
      touched.set(def.name, calls);
    }
    for (const [name, { replace, text }] of touched) bodies.set(name, replace ? text : `${bodies.get(name) ?? ""}\n${text}`);
  }
  const known = new Set(bodies.keys());
  const callers = new Map();
  for (const [name, body] of bodies) {
    // A pg_temp helper (the swap of an in-place patch) is local to its migration: a call to it is not a call to a function.
    const calls = body.toLowerCase().replace(/\bpg_temp\.\w+\s*\(/g, "(");
    for (const word of calls.matchAll(/\b([a-z_]\w+)\s*\(/g)) {
      if (word[1] !== name && known.has(word[1])) {
        if (!callers.has(word[1])) callers.set(word[1], new Set());
        callers.get(word[1]).add(name);
      }
    }
  }
  return callers;
}

/** The names, with the functions that call them, up to CALLER_DEPTH calls away. */
export function withCallers(names, callers, tests = new Map()) {
  const texts = [...tests.values()].map((text) => text.toLowerCase());
  const isHub = (name) => texts.filter((text) => new RegExp(String.raw`\b${name}\b`).test(text)).length > HUB_TESTS;
  const all = new Set(names);
  let frontier = [...names];
  for (let depth = 0; depth < CALLER_DEPTH && frontier.length > 0; depth++) {
    const next = [];
    for (const name of frontier) {
      for (const caller of callers.get(name) ?? []) {
        if (!all.has(caller) && !isHub(caller)) {
          all.add(caller);
          next.push(caller);
        }
      }
    }
    frontier = next;
  }
  return all;
}

/** The test files to run for the changed paths, given each test's name and text. allMigrations, the
 * [path, sql] pairs of every migration in order, turns on the callers of a changed function. */
export function pgtapSpecs(changed, tests, readMigration, allMigrations = null) {
  const picked = new Set();
  const names = new Set();
  let definesFunction = false;
  if (changed.some((path) => /^supabase\/(tests\/[^/]+\.sql|seed\.sql|config\.toml)$/.test(path))) return [...tests.keys()].sort();
  for (const path of changed) {
    if (path.startsWith(`${TESTS}/`) && path.endsWith(".sql") && tests.has(path)) picked.add(path);
    if (/^supabase\/migrations\/[^/]+\.sql$/.test(path)) {
      const sql = readMigration(path);
      if (sql == null) continue;
      if (DEFINES_FUNCTION.test(sql)) definesFunction = true;
      const found = namesIn(sql);
      // A migration that names no object (a data fix, a seed) could reach any test: run them all.
      if (found.size === 0) return [...tests.keys()].sort();
      for (const name of found) names.add(name);
    }
  }
  // A catalog-wide check, such as every foreign key having an index, reaches any migration, so it runs with one.
  if (changed.some((path) => /^supabase\/migrations\/[^/]+\.sql$/.test(path))) {
    for (const [path, text] of tests) if (CATALOG_WIDE.test(text)) picked.add(path);
  }
  if (definesFunction) {
    for (const [path, text] of tests) if (ALL_FUNCTIONS.test(text)) picked.add(path);
  }
  if (names.size > 0) {
    const reach = allMigrations ? withCallers(names, callGraph(allMigrations), tests) : names;
    const words = new RegExp(String.raw`\b(?:${[...reach].join("|")})\b`, "i");
    for (const [path, text] of tests) if (words.test(text)) picked.add(path);
  }
  return [...picked].sort();
}

function main() {
  const changed = readFileSync(0, "utf8").split("\n").map((line) => line.trim()).filter(Boolean);
  const tests = new Map();
  for (const file of readdirSync(TESTS)) {
    if (file.endsWith(".sql")) tests.set(`${TESTS}/${file}`, readFileSync(join(TESTS, file), "utf8"));
  }
  const read = (path) => (existsSync(path) ? readFileSync(path, "utf8") : null);
  const dir = "supabase/migrations";
  const all = existsSync(dir)
    ? readdirSync(dir).filter((file) => file.endsWith(".sql")).sort().map((file) => [`${dir}/${file}`, readFileSync(join(dir, file), "utf8")])
    : null;
  for (const path of pgtapSpecs(changed, tests, read, all)) console.log(path);
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) main();
