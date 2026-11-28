import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { READ_RPCS } from "./read-cap";

// FLOW-1348 guard: the cap's read/write class of every `.rpc("<name>")` the app calls must match the function's
// latest definition in supabase/migrations: STABLE or IMMUTABLE is a read, anything else is a write.
const here = path.dirname(fileURLToPath(import.meta.url));
const appSrc = path.resolve(here, "..");
const migrations = path.resolve(here, "../../../supabase/migrations");

function files(dir: string): string[] {
  return fs
    .readdirSync(dir, { withFileTypes: true })
    .flatMap((e) =>
      e.isDirectory()
        ? files(path.join(dir, e.name))
        : [path.join(dir, e.name)],
    );
}

function calledRpcs(): Set<string> {
  const names = new Set<string>();
  for (const f of files(appSrc)) {
    if (!/\.tsx?$/.test(f) || /\.(test|stories)\.tsx?$/.test(f)) continue;
    for (const m of fs
      .readFileSync(f, "utf8")
      .matchAll(/\.rpc\(\s*(["'`])([a-z_0-9]+)\1/g))
      names.add(m[2] ?? "");
  }
  return names;
}

// name -> is the latest definition STABLE or IMMUTABLE. Attributes sit before the body or after its closing tag.
function volatility(): Map<string, boolean> {
  const out = new Map<string, boolean>();
  for (const f of fs
    .readdirSync(migrations)
    .filter((x) => x.endsWith(".sql"))
    .sort()) {
    const sql = fs.readFileSync(path.join(migrations, f), "utf8");
    for (const m of sql.matchAll(
      /create\s+(?:or\s+replace\s+)?function\s+(?:public\.)?"?([a-z_0-9]+)"?\s*\(/gi,
    )) {
      const rest = sql.slice(m.index + m[0].length);
      const open = /\$(\w*)\$/.exec(rest);
      if (!open) continue;
      const close = rest.indexOf(open[0], open.index + open[0].length);
      const attrs = `${rest.slice(0, open.index)} ${rest
        .slice(close + open[0].length)
        .split(";", 1)
        .join("")}`;
      out.set(
        (m[1] ?? "").toLowerCase(),
        /\b(stable|immutable)\b/i.test(attrs),
      );
    }
  }
  return out;
}

describe("read-cap RPC classes", () => {
  const called = calledRpcs();
  const stable = volatility();

  it("finds the RPC calls and their definitions", () => {
    expect(called.size).toBeGreaterThan(100);
    expect(stable.size).toBeGreaterThan(100);
  });

  it("every RPC the app calls has a definition in the migrations", () => {
    expect([...called].filter((n) => !stable.has(n))).toEqual([]);
  });

  it("an RPC is a read in the cap exactly when it is STABLE or IMMUTABLE", () => {
    const wrongRead = [...called].filter(
      (n) => READ_RPCS.has(n) && stable.get(n) !== true,
    );
    const wrongWrite = [...called].filter(
      (n) => !READ_RPCS.has(n) && stable.get(n) === true,
    );
    expect({ wrongRead, wrongWrite }).toEqual({
      wrongRead: [],
      wrongWrite: [],
    });
  });

  it("READ_RPCS names only RPCs the app calls", () => {
    expect([...READ_RPCS].filter((n) => !called.has(n))).toEqual([]);
  });
});
