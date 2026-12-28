import assert from "node:assert/strict";
import { test } from "node:test";
import { CALLER_DEPTH, HUB_TESTS, callGraph, namesIn, pgtapSpecs, withCallers } from "./pgtap-specs.mjs";

const T = "supabase/tests/database";

test("namesIn finds functions, tables, views and triggers, not keywords", () => {
  const sql = `
    -- create table ignored_in_comment (id int);
    create or replace function public.list_widgets(p int) returns table (id int) language sql as $$ select 1 $$;
    create table if not exists private.widget_marks (id int);
    alter table only public.widgets add column size int;
    create trigger widgets_touch before update on public.widgets for each row execute function private.touch();
    create or replace view widget_totals as select 1;
    select pg_temp.anchor_count('x');`;
  assert.deepEqual([...namesIn(sql)].sort(), ["list_widgets", "touch", "widget_marks", "widget_totals", "widgets", "widgets_touch"]);
});

test("pgtapSpecs picks changed tests and tests naming a changed object", () => {
  const tests = new Map([
    [`${T}/widgets.test.sql`, "select list_widgets(1);"],
    [`${T}/gadgets.test.sql`, "select list_gadgets(1);"],
    [`${T}/changed.test.sql`, "select 1;"],
    [`${T}/widget_marks_extra.test.sql`, "select * from widgets_extra;"],
  ]);
  const migrations = { "supabase/migrations/20990101000000_w.sql": "create function list_widgets() returns int as $$ select 1 $$;" };
  const picked = pgtapSpecs(
    ["supabase/migrations/20990101000000_w.sql", `${T}/changed.test.sql`, "app/src/x.ts"],
    tests,
    (path) => migrations[path] ?? null,
  );
  assert.deepEqual(picked, [`${T}/changed.test.sql`, `${T}/widgets.test.sql`]);
});

test("pgtapSpecs picks nothing for a change outside the database", () => {
  assert.deepEqual(pgtapSpecs(["docs/backlog/TASKS.md"], new Map([[`${T}/a.test.sql`, "select 1;"]]), () => null), []);
});

test("namesIn reads the in-place patch, drops, policies and indexes, and skips returns trigger", () => {
  const sql = `
    select pg_temp.anchor_count(pg_get_functiondef('public.list_gizmos(uuid, text)'::regprocedure), 'x');
    drop function if exists private.old_gizmo;
    create policy gizmo_read on public.gizmo_rows for select using (true);
    create index gizmo_idx on gizmo_parts (id);
    create function private.touch_gizmo() returns trigger security definer set search_path = '' as $$ begin return new; end $$;`;
  assert.deepEqual([...namesIn(sql)].sort(), ["gizmo_parts", "gizmo_rows", "list_gizmos", "old_gizmo", "touch_gizmo"]);
});

test("pgtapSpecs runs every file for a migration that names nothing, or a helper change", () => {
  const tests = new Map([[`${T}/a.test.sql`, "select 1;"], [`${T}/b.test.sql`, "select 2;"]]);
  const all = [`${T}/a.test.sql`, `${T}/b.test.sql`];
  assert.deepEqual(pgtapSpecs(["supabase/migrations/1_x.sql"], tests, () => "update public.rows set a = 1;"), all);
  assert.deepEqual(pgtapSpecs(["supabase/tests/helpers.sql"], tests, () => null), all);
});

test("pgtapSpecs runs a catalog-wide file with any migration change, and not for a change elsewhere", () => {
  const tests = new Map([
    [`${T}/all_fks.test.sql`, "-- pgtap: catalog-wide\nselect plan(1);"],
    [`${T}/one.test.sql`, "select list_widgets();"],
  ]);
  const migration = () => "create table public.gadgets (id int);";
  assert.deepEqual(pgtapSpecs(["supabase/migrations/1_x.sql"], tests, migration), [`${T}/all_fks.test.sql`]);
  assert.deepEqual(pgtapSpecs(["app/src/x.ts"], tests, () => null), []);
});

const OLD = "supabase/migrations/1_old.sql";
const NEW = "supabase/migrations/2_new.sql";
const migrations = [
  [OLD, "create function private.leaf_charges() returns int language sql as $$ select 1 $$;\n" +
    "create function public.mid_read() returns int language sql as $$ select private.leaf_charges() $$;\n" +
    "create function public.top_rpc() returns int language sql as $$ select public.mid_read() $$;\n" +
    "create function public.dropped_caller() returns int language sql as $$ select private.leaf_charges() $$;"],
  // The latest definition wins: dropped_caller no longer calls leaf_charges.
  ["supabase/migrations/1b.sql", "create or replace function public.dropped_caller() returns int language sql as $$ select 2 $$;"],
  [NEW, "create or replace function private.leaf_charges() returns int language sql as $$ select 3 $$;"],
];

test("callGraph: the latest definition wins, and an in-place patch adds the calls in its text", () => {
  const graph = callGraph([
    ...migrations,
    ["supabase/migrations/3_patch.sql", "select pg_temp.swap(pg_get_functiondef('public.patched(int)'::regprocedure), 'a', 'select private.leaf_charges()');"],
  ]);
  assert.deepEqual([...graph.get("leaf_charges")].sort(), ["mid_read", "patched"]);
  assert.deepEqual([...graph.get("mid_read")], ["top_rpc"]);
});

test("withCallers walks callers up to the depth, and skips a hub named by many tests", () => {
  const graph = callGraph(migrations);
  assert.deepEqual([...withCallers(new Set(["leaf_charges"]), graph)].sort(), ["leaf_charges", "mid_read", "top_rpc"]);
  const crowd = new Map(Array.from({ length: 70 }, (_, i) => [`t${i}`, "select mid_read();"]));
  assert.deepEqual([...withCallers(new Set(["leaf_charges"]), graph, crowd)], ["leaf_charges"]);
});

test("pgtapSpecs runs a test that names only a caller of a changed function (FLOW-1443's recurring_charges)", () => {
  const tests = new Map([
    [`${T}/via_caller.test.sql`, "select top_rpc();"],
    [`${T}/unrelated.test.sql`, "select other();"],
  ]);
  const read = (path) => migrations.find(([name]) => name === path)?.[1] ?? null;
  assert.deepEqual(pgtapSpecs([NEW], tests, read, migrations), [`${T}/via_caller.test.sql`]);
  // Without the call graph, only the direct names are reached, as before.
  assert.deepEqual(pgtapSpecs([NEW], tests, read), []);
});

test("pgtapSpecs runs an all-functions test for any migration that creates or replaces a function (FLOW-1468's mcp_get_fixed_asset)", () => {
  const tests = new Map([
    [`${T}/sweep.test.sql`, "-- pgtap: all-functions\nselect plan(1);"],
    [`${T}/other.test.sql`, "select 1;"],
  ]);
  const fn = () => "create or replace function public.mcp_get_fixed_asset(uuid) returns jsonb language sql as $$ select null::jsonb $$;";
  assert.deepEqual(pgtapSpecs(["supabase/migrations/1_x.sql"], tests, fn), [`${T}/sweep.test.sql`]);
  const patch = () => "select pg_get_functiondef('public.mcp_get_fixed_asset(uuid)'::regprocedure);";
  assert.deepEqual(pgtapSpecs(["supabase/migrations/1_x.sql"], tests, patch), [`${T}/sweep.test.sql`]);
  // A table-only migration does not run it, and nor does a change outside the database.
  const table = () => "create table public.gadgets (id int);";
  assert.deepEqual(pgtapSpecs(["supabase/migrations/1_x.sql"], tests, table), []);
  assert.deepEqual(pgtapSpecs(["app/src/x.ts"], tests, () => null), []);
});

test("callGraph reads a tagged dollar-quoted body, as the live migrations write them", () => {
  const graph = callGraph([
    ["supabase/migrations/1.sql",
      "create function private.leaf() returns int language sql as $function$ select 1 $function$;\n" +
      "create function public.caller() returns int language sql as $function$ select private.leaf() $function$;"],
  ]);
  assert.deepEqual([...graph.get("leaf")], ["caller"]);
});

test("callGraph ignores a call that appears only in a comment", () => {
  const graph = callGraph([
    ["supabase/migrations/1.sql",
      "create function private.leaf() returns int language sql as $$ select 1 $$;\n" +
      "create function public.caller() returns int language sql as $$ -- select private.leaf()\n select 1 $$;"],
  ]);
  assert.equal(graph.get("leaf"), undefined);
});

test("withCallers follows a caller CALLER_DEPTH hops away, and not one hop further", () => {
  const chain = [
    ["supabase/migrations/1.sql",
      "create function private.hop_zero() returns int language sql as $$ select 1 $$;\n" +
      "create function private.hop_one() returns int language sql as $$ select private.hop_zero() $$;\n" +
      "create function private.hop_two() returns int language sql as $$ select private.hop_one() $$;\n" +
      "create function private.hop_three() returns int language sql as $$ select private.hop_two() $$;\n" +
      "create function private.hop_four() returns int language sql as $$ select private.hop_three() $$;\n" +
      "create function private.hop_five() returns int language sql as $$ select private.hop_four() $$;"],
  ];
  const graph = callGraph(chain);
  assert.equal(CALLER_DEPTH, 4);
  assert.deepEqual([...withCallers(new Set(["hop_zero"]), graph)].sort(),
    ["hop_four", "hop_one", "hop_three", "hop_two", "hop_zero"]);
  const tests = new Map([
    [`${T}/four.test.sql`, "select hop_four();"],
    [`${T}/five.test.sql`, "select hop_five();"],
  ]);
  assert.deepEqual(
    pgtapSpecs(["supabase/migrations/1.sql"], tests, () => "create or replace function private.hop_zero() returns int language sql as $$ select 2 $$;", chain),
    [`${T}/four.test.sql`],
  );
});

test("withCallers follows a hub named by HUB_TESTS files, and skips one named by one more", () => {
  const graph = callGraph([
    ["supabase/migrations/1.sql",
      "create function private.leaf() returns int language sql as $$ select 1 $$;\n" +
      "create function public.hub() returns int language sql as $$ select private.leaf() $$;"],
  ]);
  assert.equal(HUB_TESTS, 60);
  const named = (count) => new Map(Array.from({ length: count }, (_, i) => [`t${i}`, "select hub();"]));
  assert.deepEqual([...withCallers(new Set(["leaf"]), graph, named(HUB_TESTS))].sort(), ["hub", "leaf"]);
  assert.deepEqual([...withCallers(new Set(["leaf"]), graph, named(HUB_TESTS + 1))], ["leaf"]);
});

test("pgtapSpecs runs an all-functions test when a migration drops or alters a function", () => {
  const tests = new Map([
    [`${T}/sweep.test.sql`, "-- pgtap: all-functions\nselect plan(1);"],
    [`${T}/other.test.sql`, "select 1;"],
  ]);
  assert.deepEqual(
    pgtapSpecs(["supabase/migrations/1_x.sql"], tests, () => "drop function if exists public.mcp_get_fixed_asset(uuid);"),
    [`${T}/sweep.test.sql`],
  );
  assert.deepEqual(
    pgtapSpecs(["supabase/migrations/1_x.sql"], tests, () => "alter function public.mcp_get_fixed_asset(uuid) stable;"),
    [`${T}/sweep.test.sql`],
  );
});
