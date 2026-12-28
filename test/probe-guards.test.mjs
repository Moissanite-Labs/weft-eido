// Probe handlers rest when the state does not change (#126). The figures
// run in a browser, so these read the source for the guards the frame
// relies on: a settled figure is only woken by a real change.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const harmonic = fs.readFileSync(path.join(repo, "site", "assets", "harmonic.js"), "utf8");
const chebyshev = fs.readFileSync(path.join(repo, "site", "assets", "research-chebyshev.js"), "utf8");

test("the roughness probe returns on the value it already holds", () => {
  assert.match(harmonic, /const setProbe = \(next\) => \{ if \(next === probe\) return; probe = next; handle\.invalidate\(\); \};/,
    "roughness guards before invalidating, including a leave with no probe set");
  assert.match(harmonic, /addEventListener\("pointerleave", \(\) => setProbe\(null\)\)/,
    "leaving goes through the same guard");
});

test("the tongues probe returns when both coordinates match", () => {
  assert.match(harmonic, /if \(next\.omega === probe\.omega && next\.K === probe\.K\) return;/,
    "tongues guards on both coordinates before invalidating");
});

test("the alpha drag returns on a repeat value with no preset set", () => {
  assert.match(chebyshev, /if \(next === state\.alpha && state\.preset === null\) return;/,
    "a repeat alpha skips changed(), but landing on a preset alpha still clears the preset");
});
