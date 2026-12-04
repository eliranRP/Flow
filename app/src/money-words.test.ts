import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

// FLOW-1412 guard (DESIGN-RULES §3.6, decision 0278): the app says "רווח" ("נקי" means after tax) and
// "מחיר רכישה", never the words the glossary rejects. Source, stories and tests are all read.
const here = path.dirname(fileURLToPath(import.meta.url));
const REJECTED = ["רווח נקי", "הרווח הנקי", "מחיר קנייה", "מחיר הקנייה"] as const;

function files(dir: string): string[] {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? files(path.join(dir, e.name)) : [path.join(dir, e.name)]));
}

describe("money words", () => {
  it("keeps the rejected words out of the app", () => {
    const found = files(here)
      .filter((f) => /\.(tsx?|css|json)$/.test(f) && f !== fileURLToPath(import.meta.url))
      .flatMap((f) => {
        const text = fs.readFileSync(f, "utf8");
        return REJECTED.filter((word) => text.includes(word)).map((word) => `${path.relative(here, f)}: ${word}`);
      });
    expect(found).toEqual([]);
  });
});
