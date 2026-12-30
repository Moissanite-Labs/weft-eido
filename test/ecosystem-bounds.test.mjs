// The stated bounds in ecosystem.js are the bounds the code uses.
// On main, MIN, MAX, JERK_MAX, and SCROLL_MAX were read nowhere, the
// ratio clamped to written-out 1 and 2, and the state line claimed
// every entry sat in [0, 1] while the ratio sat outside it (#82).
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const js = fs.readFileSync(path.join(repo, "site", "assets", "ecosystem.js"), "utf8");

test("every stated bound is read outside its definition", () => {
  const def = js.match(/export const BOUNDS = Object\.freeze\(\{([^}]*)\}\)/);
  assert.ok(def, "BOUNDS is stated once");
  const keys = [...def[1].matchAll(/([A-Z_]+):/g)].map((m) => m[1]);
  assert.deepEqual(keys, ["MIN", "MAX", "RATIO_MIN", "RATIO_MAX", "TENSION_REST", "TENSION_JERK"]);
  for (const key of keys) {
    assert.match(js, new RegExp(`BOUNDS\\.${key}\\b`), `${key} is read, not only stated`);
  }
  assert.doesNotMatch(js, /JERK_MAX|SCROLL_MAX/, "bounds nothing reads stay out");
});

test("rest, jerk, scroll, and tension clamp through the stated bounds", () => {
  assert.match(js, /const clampState = \(v\) => clamp\(v, BOUNDS\.MIN, BOUNDS\.MAX\);/);
  assert.match(js, /S\.rest = clampState\(score\);/);
  assert.match(js, /S\.jerk = clampState\(s\.jerk\);/);
  assert.match(js, /S\.scroll = clampState\(s\.scroll\);/);
  assert.match(js, /const tension = \(\) => clampState\(/);
});

test("the ratio clamps through its stated bounds", () => {
  assert.match(js, /RATIO_MIN: 1, RATIO_MAX: 2/);
  assert.match(js, /S\.ratio = clamp\(r, BOUNDS\.RATIO_MIN, BOUNDS\.RATIO_MAX\);/);
  assert.doesNotMatch(js, /S\.ratio = clamp\(r, 1, 2\);/);
});

test("the state line names both ranges", () => {
  assert.match(js, /rest, scroll, jerk, and tension in \[\$\{BOUNDS\.MIN\}, \$\{BOUNDS\.MAX\}\]; ratio in \[\$\{BOUNDS\.RATIO_MIN\}, \$\{BOUNDS\.RATIO_MAX\}\]/);
  assert.doesNotMatch(js, /every entry in \[0, 1\]/);
});
