// Cross-tab reading weave sync (#137, proposal 3, reading weave half).
// The panel runs in a browser, so this pins the listener guards in the
// source, the same shape as the condense sync tests.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const js = fs.readFileSync(path.join(repo, "src", "reading-weave.js"), "utf8");
const start = js.indexOf("Another tab shares the stored off");
const end = js.indexOf("const status =", start);
assert.ok(start >= 0 && end > start, "storage listener found in reading-weave.js");
const listener = js.slice(start, end);

test("the listener is registered only when storage is on, and cleaned up on destroy", () => {
  assert.match(listener, /if \(o\.storage !== false\) listen\(ownerWin, "storage"/);
});

test("the listener acts only on this panel's local storage keys", () => {
  assert.match(listener, /ev\.storageArea !== local/);
  assert.match(listener, /ev\.key === `\$\{o\.storage\}-off`/);
  assert.match(listener, /ev\.key === `\$\{o\.storage\}-min`/);
});

test("applying another tab's change writes nothing back", () => {
  assert.match(listener, /setOff\(next, false\)/);
  assert.match(listener, /setMin\(next, false\)/);
  assert.doesNotMatch(listener, /store\.set/);
  assert.match(js, /const setOff = \(v, write = true\)/);
  assert.match(js, /const setMin = \(m, write = true\)/);
  assert.match(js, /if \(write\) store\.set\("off"/);
  assert.match(js, /if \(write\) store\.set\("min"/);
});

test("a repeat of the current state repaints nothing", () => {
  assert.match(listener, /if \(next !== off\) setOff\(next, false\)/);
  assert.match(listener, /if \(next !== minimised\) setMin\(next, false\)/);
});

test("a cleared store reads as the first visit defaults", () => {
  assert.match(listener, /ev\.key === null \|\| ev\.key === `\$\{o\.storage\}-off`/);
  assert.match(listener, /ev\.key === null \|\| ev\.key === `\$\{o\.storage\}-min`/);
  assert.equal(listener.match(/const next = ev\.key !== null && ev\.newValue === "1";/g).length, 2);
});
