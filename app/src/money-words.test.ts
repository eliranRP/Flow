import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

// FLOW-1412 guard (DESIGN-RULES §3.6, decision 0278): the app says "רווח" ("נקי" means after tax) and
// "מחיר רכישה", never the words the glossary rejects. Source, stories, unit tests and the e2e and perf specs
// that drive the UI by these labels are all read, and so are the edge functions, whose exports and MCP statement
// the user downloads (FLOW-1420).
const here = path.dirname(fileURLToPath(import.meta.url));
const roots = ["src", "e2e", "perf", "../supabase/functions"].map((dir) => path.resolve(here, "..", dir)).filter((dir) => fs.existsSync(dir));
const REJECTED = ["רווח נקי", "הרווח הנקי", "מחיר קנייה", "מחיר הקנייה"] as const;

function files(dir: string): string[] {
  return fs
    .readdirSync(dir, { withFileTypes: true })
    .filter((e) => e.name !== "node_modules")
    .flatMap((e) => (e.isDirectory() ? files(path.join(dir, e.name)) : [path.join(dir, e.name)]));
}

describe("money words", () => {
  it("keeps the rejected words out of the app and the edge functions", () => {
    const found = roots
      .flatMap(files)
      .filter((f) => /\.(tsx?|css|json)$/.test(f) && f !== fileURLToPath(import.meta.url))
      .flatMap((f) => {
        const text = fs.readFileSync(f, "utf8");
        return REJECTED.filter((word) => text.includes(word)).map((word) => `${path.relative(path.resolve(here, ".."), f)}: ${word}`);
      });
    expect(found).toEqual([]);
  });
});
