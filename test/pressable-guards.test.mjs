// Pressed chips rest on a repeat click (#128). The figures run in a
// browser, so these read the source for the guards the handlers rely on:
// a click on the choice already held changes nothing, so it does nothing.
// Main shares one pressable through site/assets/page-controls.js, so the
// preset and arm chip guards are checked there, with the import that
// puts each figure's chips under it.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const read = (name) => fs.readFileSync(path.join(repo, "site", "assets", name), "utf8");
const guard = /if \(b\.getAttribute\("aria-pressed"\) === "true"\) return;/;
const shared = /import \{[^}]*\bpressable\b[^}]*\} from "\.\/page-controls\.js";/;

test("the harmonic chips return on the pressed chip", () => {
  assert.match(read("harmonic.js"), guard,
    "mechanism, timbre, and rule chips guard before onPick, so the automaton keeps its rows");
});

test("the preset chips return on the pressed chip", () => {
  assert.match(read("research-chebyshev.js"), shared,
    "the preset chips use the shared pressable");
  assert.match(read("page-controls.js"), guard,
    "preset chips guard before changed() runs its three describes");
});

test("the suite arm chips return on the pressed chip", () => {
  assert.match(read("research-suite.js"), shared,
    "the arm chips use the shared pressable");
  assert.match(read("page-controls.js"), guard,
    "morph and graft arm chips guard before since resets and the figure replays");
});

test("the bench button returns when eps already holds the bench value", () => {
  assert.match(read("research-chebyshev.js"),
    /bench\?\.addEventListener\("click", \(\) => \{ if \(state\.eps === EPS_BENCH\) return;/,
    "a repeat bench click skips changed()");
});
