// FLOW-877 / FLOW-878: mercury-connect and mercury-sync call Supabase with the service key or the
// caller's token. Each client refuses a redirect and gives up after a timeout, so a hop cannot
// carry the key and a hung call cannot sit open.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const files = {
  connect: readFileSync(new URL("../supabase/functions/mercury-connect/index.ts", import.meta.url), "utf8"),
  sync: readFileSync(new URL("../supabase/functions/mercury-sync/index.ts", import.meta.url), "utf8"),
};

function clients(source) {
  return [...source.matchAll(/createClient(?:<[^>]+>)?\([^;]+?\n\s*\}\);/gs)].map((match) => match[0]);
}

test("mercury-connect's user and service clients refuse a redirect and time out at 30 s", () => {
  assert.match(files.connect, /import \{ boundedFetch, empty, json \} from "\.\.\/_shared\/http\.ts"/);
  const found = clients(files.connect);
  assert.equal(found.length, 2, "mercury-connect builds two Supabase clients");
  for (const client of found) {
    assert.match(client, /fetch:\s*boundedFetch\(30_000\)/, client);
  }
});

test("mercury-sync's service client waits up to 120 s, and the caller's client 30 s", () => {
  assert.match(files.sync, /import \{ boundedFetch, empty, json \} from "\.\.\/_shared\/http\.ts"/);
  const found = clients(files.sync);
  assert.equal(found.length, 2, "mercury-sync builds two Supabase clients");
  assert.match(found[0], /fetch:\s*boundedFetch\(120_000\)/, "the service client");
  assert.match(found[1], /fetch:\s*boundedFetch\(30_000\)/, "the caller's client");
});
