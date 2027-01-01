// Map readout, flow button, and bounds guards (#82, proposals 1, 3, 5).
// The page runs in a browser, so these read the source for the guards.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const js = fs.readFileSync(path.join(repo, "site", "assets", "ecosystem.js"), "utf8");

test("the map readout writes once per place", () => {
  assert.match(js, /if \(place\.id === describedId\) return;\s+describedId = place\.id;/,
    "a repeat move over one place skips the live region write");
});

test("the flow button states the reduced motion reason", () => {
  assert.match(js, /flowBtn\.disabled = still;/, "the button rests while reduced motion holds");
  assert.match(js, /"Flow: off, reduced motion"/, "the label carries the reason as text");
  assert.match(js, /matchMedia\("\(prefers-reduced-motion: reduce\)"\)\.addEventListener\?\.\("change"/,
    "a setting change after load repaints the button");
});

test("rest, jerk, and scroll clamp through the stated bounds", () => {
  assert.match(js, /const clamp01 = \(v\) => clamp\(v, BOUNDS\.MIN, BOUNDS\.MAX\);/,
    "the stated bounds are the bounds the clamp uses");
  assert.match(js, /ratio \$\{S\.ratio\.toFixed\(3\)\} in \[1, 2\]/,
    "the state line names the ratio range beside the other entries");
});
