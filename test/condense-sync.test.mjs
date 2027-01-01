// Cross-tab condense sync (#137, proposal 3, condense half).
// The panel runs in a browser, so this covers the stored value parser
// directly and pins the listener guards in the source.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { parseStoredLevel } from "../src/condense.js";

const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const js = fs.readFileSync(path.join(repo, "src", "condense.js"), "utf8");
const start = js.indexOf("Another tab shares the stored level");
const end = js.indexOf("The ratchet", start);
assert.ok(start >= 0 && end > start, "storage listener found in condense.js");
const listener = js.slice(start, end);

test("a missing or unreadable stored level reads as a first visit", () => {
  assert.deepEqual(parseStoredLevel(null), { level: 0, lv: {} });
  assert.deepEqual(parseStoredLevel(undefined), { level: 0, lv: {} });
  assert.deepEqual(parseStoredLevel("not json"), { level: 0, lv: {} });
  assert.deepEqual(parseStoredLevel('"dark"'), { level: 0, lv: {} });
  assert.deepEqual(parseStoredLevel("null"), { level: 0, lv: {} });
});

test("a bare number and the current object shape both parse", () => {
  assert.deepEqual(parseStoredLevel("2"), { level: 2, lv: {} });
  assert.deepEqual(
    parseStoredLevel('{"level":3,"lv":{"abcd1234":2}}'),
    { level: 3, lv: { abcd1234: 2 } },
  );
  assert.deepEqual(parseStoredLevel('{"level":1,"lv":"no"}'), { level: 1, lv: {} });
  assert.deepEqual(parseStoredLevel('{"lv":{}}'), { level: 0, lv: {} });
});

test("the load path and the listener read stored levels through the parser", () => {
  assert.match(js, /parseStoredLevel\(store\.get\(key\)\)/);
  assert.match(listener, /parseStoredLevel\(ev\.key === null \? null : ev\.newValue\)/);
});

test("the listener acts only on this panel's local storage keys", () => {
  assert.match(listener, /if \(storage !== false\) on\(window, "storage"/);
  assert.match(listener, /ev\.storageArea !== localStorage/);
  assert.match(listener, /ev\.key === `\$\{storage\}-off`/);
  assert.match(listener, /ev\.key === `\$\{storage\}-min`/);
  assert.match(listener, /ev\.key === `\$\{storage\}\$\{key\}`/);
});

test("applying another tab's change writes nothing back", () => {
  assert.match(listener, /ui\.setOff\(next, true, false\)/);
  assert.match(listener, /ui\.setMin\(ev\.key !== null && ev\.newValue === "1", false\)/);
  assert.doesNotMatch(listener, /save\(\)|store\.set/);
  assert.match(js, /const setOff = \(o, show = true, write = true\)/);
  assert.match(js, /if \(write\) store\.set\("-off"/);
  assert.match(js, /if \(write\) store\.set\("-min"/);
});

test("a repeat of the current level repaints nothing", () => {
  assert.match(listener, /let changed = to !== level;/);
  assert.match(listener, /if \(!changed\) return;/);
  assert.match(listener, /if \(next !== off\)/);
});

test("the headless panel carries every method the listener calls", () => {
  const start = js.indexOf("function headless()");
  const end = js.indexOf("function buildPanel()", start);
  assert.ok(start >= 0 && end > start, "headless() found in condense.js");
  const headless = js.slice(start, end);
  for (const method of ["announce", "update", "setMin", "setOff", "destroy"]) {
    assert.match(headless, new RegExp(`\\b${method}\\(`), `headless ${method}`);
  }
  assert.match(js, /return \{ announce, update, setOff, setMin, destroy/);
});
