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

// The status region is shared by every copy button. Replay the real
// handler with a deferred clipboard and controlled frames and timers:
// a delayed press on one button must not overwrite or clear the
// announcement of a later press on another button.
function copyHarness(clipboard) {
  const start = js.indexOf("async function copyText");
  const end = js.indexOf("async function initSources");
  assert.ok(start >= 0 && end > start, "copy handler found in loom.js");
  const frames = [];
  const timers = [];
  let handler = null;
  let status = null;
  const targets = {};
  const document = {
    createElement: () => ({ dataset: {}, textContent: "", setAttribute() {}, remove() {} }),
    body: { appendChild(el) { status = el; } },
    addEventListener: (type, fn) => { if (type === "click") handler = fn; },
    querySelector: (sel) => targets[sel] ?? null,
  };
  const initCopy = new Function(
    "document", "navigator", "requestAnimationFrame", "setTimeout", "clearTimeout",
    `${js.slice(start, end)}\nreturn initCopy;`,
  )(document, { clipboard }, (fn) => frames.push(fn),
    (fn, ms) => { timers.push({ fn, ms }); return timers.length; }, () => {});
  initCopy();
  const button = (dataset) => {
    const btn = { dataset, textContent: "Copy", closest: (sel) => (sel === "button.copy" ? btn : null) };
    return btn;
  };
  return {
    targets,
    button,
    click: (btn) => handler({ target: btn }),
    status: () => status.textContent,
    flushFrames: () => { while (frames.length) frames.shift()(); },
    fireTimer: (i) => timers[i].fn(),
    timerCount: () => timers.length,
  };
}

test("a delayed copy does not overwrite a later loading announcement", async () => {
  let resolveA;
  const h = copyHarness({ writeText: () => new Promise((r) => { resolveA = r; }) });
  h.targets["#b"] = { dataset: { src: "src/b.js", srcState: "loading" }, textContent: "Loading src/b.js..." };
  const a = h.button({ copyText: "alpha" });
  const b = h.button({ copyTarget: "#b" });
  const pressA = h.click(a); // clipboard pending
  await h.click(b); // source still loading
  h.flushFrames();
  assert.equal(b.textContent, "Copy failed");
  assert.equal(h.status(), "Source not loaded yet");
  resolveA();
  await pressA;
  h.flushFrames();
  assert.equal(a.textContent, "Copied", "the delayed press still paints its own button");
  assert.equal(h.status(), "Source not loaded yet", "the later announcement stands");
  assert.equal(h.timerCount(), 2, "both reset timers are pending");
  h.fireTimer(1); // the delayed press resets first
  assert.equal(a.textContent, "Copy");
  assert.equal(h.status(), "Source not loaded yet", "its reset does not clear the later announcement");
  h.fireTimer(0); // the later press resets
  assert.equal(b.textContent, "Copy");
  assert.equal(h.status(), "", "the latest press clears its own announcement");
});

test("a delayed copy does not overwrite a later ready announcement", async () => {
  let resolveA;
  let calls = 0;
  const h = copyHarness({
    writeText: () => (++calls === 1 ? new Promise((r) => { resolveA = r; }) : Promise.resolve()),
  });
  h.targets["#b"] = { dataset: { src: "src/b.js", srcState: "ready" }, textContent: "beta" };
  const a = h.button({ copyText: "alpha" });
  const b = h.button({ copyTarget: "#b" });
  const pressA = h.click(a); // clipboard pending
  await h.click(b); // ready, copies at once
  h.flushFrames();
  assert.equal(b.textContent, "Copied");
  assert.equal(h.status(), "Copied to clipboard");
  resolveA();
  await pressA;
  h.flushFrames();
  assert.equal(a.textContent, "Copied");
  assert.equal(h.status(), "Copied to clipboard", "the later announcement stands");
  h.fireTimer(1);
  assert.equal(h.status(), "Copied to clipboard", "the delayed reset clears nothing");
  h.fireTimer(0);
  assert.equal(h.status(), "", "the latest press clears its own announcement");
});
