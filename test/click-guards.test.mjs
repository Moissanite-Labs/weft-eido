// Document click guards (#133, proposals 1, 2, 3).
// The page runs in a browser, so these read the source for the guards.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const js = fs.readFileSync(path.join(repo, "site", "assets", "loom.js"), "utf8");

test("only a plain same tab link click stores the origin", () => {
  assert.match(js, /if \(ev\.defaultPrevented \|\| ev\.button !== 0 \|\| ev\.metaKey \|\| ev\.ctrlKey \|\| ev\.shiftKey \|\| ev\.altKey\) return;/,
    "a modified click stores nothing");
  assert.match(js, /if \(!a \|\| \(a\.target && a\.target !== "_self"\) \|\| a\.hasAttribute\("download"\)\) return;/,
    "a target that leaves this tab stores nothing");
  assert.match(js, /const r = ev\.detail \? null : a\.getBoundingClientRect\(\);/,
    "a keyboard click takes the link box, not 0, 0");
  assert.match(js, /const x = r \? r\.left \+ r\.width \/ 2 : ev\.clientX;/,
    "the stored point is the centre of that box");
});

test("copy refuses a placeholder, and only the latest press paints", () => {
  assert.match(js, /const notReady = target\?\.dataset\.src && target\.dataset\.srcState !== "ready";/,
    "a source block that is not ready is not copied");
  assert.match(js, /const ok = text \? await copyText\(text\) : false;/,
    "empty text fails instead of copying nothing as a success");
  assert.match(js, /const seq = \(btn\._copySeq = \(btn\._copySeq \|\| 0\) \+ 1\);/,
    "each press takes a sequence number");
  assert.match(js, /if \(seq !== btn\._copySeq\) return;/,
    "an earlier press that finishes last does not paint");
  assert.match(js, /status\.textContent = ""; \/\/ clear first, so a repeat result announces again/,
    "the live region clears before it speaks");
});

test("source blocks load in parallel and carry their state", () => {
  assert.match(js, /await Promise\.all\(\[\.\.\.document\.querySelectorAll\("code\[data-src\]"\)\]\.map\(async \(code\) => \{/,
    "the fetches run in parallel");
  assert.match(js, /code\.dataset\.srcState = "loading";/, "a block starts loading");
  assert.match(js, /code\.dataset\.srcState = "ready";/, "a loaded block is ready");
  assert.match(js, /code\.dataset\.srcState = "failed";/, "a failed block says so");
});
