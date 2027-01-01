// Cross-tab theme and hue sync (#137, proposals 1 and 2).
// The page runs in a browser, so this replays the real theme and hue
// functions from site/assets/loom.js with fake storage events.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { hueDegrees } from "../site/assets/loom-inputs.js";

const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const js = fs.readFileSync(path.join(repo, "site", "assets", "loom.js"), "utf8");

function harness(startPref = "system", systemLight = true, opts = {}) {
  const start = js.indexOf("const THEMES");
  const end = js.indexOf("\nasync function copyText", start);
  assert.ok(start >= 0 && end > start, "theme functions found in loom.js");
  const src = js.slice(start, end);
  const hueStart = js.indexOf("/** Set the site hue");
  const hueEnd = js.indexOf("\n", js.indexOf("export const getHue", hueStart));
  assert.ok(hueStart >= 0 && hueEnd > hueStart, "hue functions found in loom.js");
  const hueSrc = js.slice(hueStart, hueEnd)
    .replace("export function setHue", "function setHue")
    .replace("export const getHue", "const getHue");
  const attrs = new Map([["data-pref", startPref]]);
  const style = new Map();
  const root = {
    getAttribute: (k) => attrs.get(k) ?? null,
    setAttribute: (k, v) => attrs.set(k, v),
    style: { setProperty: (k, v) => style.set(k, v) },
  };
  const btn = {
    textContent: "",
    labels: new Map(),
    setAttribute(k, v) { this.labels.set(k, v); },
    getBoundingClientRect: () => ({ left: 0, top: 0, width: 10, height: 10 }),
  };
  const handlers = { document: {}, window: {} };
  const meta = { attrs: new Map(), setAttribute(k, v) { this.attrs.set(k, v); }, getAttribute(k) { return this.attrs.get(k) ?? null; } };
  const document = {
    querySelectorAll: () => [btn],
    // #93 writes the browser bar through this tag; the stand-in answers it
    // so applyTheme's guarded write runs against a real-looking meta.
    querySelector: (sel) => (sel === 'meta[name="theme-color"]' ? meta : null),
    addEventListener: (type, fn) => { handlers.document[type] = fn; },
  };
  const localStorage = { name: "local" };
  const window = {
    localStorage,
    addEventListener: (type, fn) => { handlers.window[type] = fn; },
  };
  const lightMQ = { matches: systemLight, addEventListener() {} };
  let repaints = 0;
  const refreshPalette = () => { repaints += 1; };
  const stored = [];
  const store = opts.store ?? ((kind, key, value) => stored.push([kind, key, value]));
  const S = { hue: opts.hue ?? 0 };
  const ripple = () => {};
  const { initTheme, setHue, getHue } = new Function(
    "root", "document", "window", "lightMQ", "refreshPalette", "store", "ripple", "S", "hueDegrees",
    `${hueSrc}\n${src}; return { initTheme, setHue, getHue };`,
  )(root, document, window, lightMQ, refreshPalette, store, ripple, S, hueDegrees);
  initTheme();
  const fire = (ev) => handlers.window.storage({ storageArea: localStorage, ...ev });
  const click = () => handlers.document.click({ target: { closest: () => btn } });
  return { attrs, btn, fire, click, stored, style, setHue, getHue, localStorage, repaints: () => repaints };
}

test("a theme chosen in another tab applies here, and the next press cycles from it", () => {
  const h = harness("light");
  h.fire({ key: "eido-theme", newValue: "dark" });
  assert.equal(h.attrs.get("data-pref"), "dark");
  assert.equal(h.attrs.get("data-theme"), "dark");
  assert.equal(h.btn.textContent, "dark");
  // #101 (label-in-name) starts the accessible name with the visible word.
  assert.equal(h.btn.labels.get("aria-label"), "dark theme. Activate to change.");
  h.click();
  assert.deepEqual(h.stored, [["local", "eido-theme", "system"]], "the press moves on from dark, not back to it");
});

test("a repeat of the current theme repaints nothing", () => {
  const h = harness("dark");
  const before = h.repaints();
  h.fire({ key: "eido-theme", newValue: "dark" });
  assert.equal(h.repaints(), before);
});

test("a missing or unknown theme value reads as system", () => {
  const h = harness("dark", true);
  h.fire({ key: "eido-theme", newValue: null });
  assert.equal(h.attrs.get("data-pref"), "system");
  assert.equal(h.attrs.get("data-theme"), "light", "system resolves from the system setting");
  assert.equal(h.btn.textContent, "auto");
  const h2 = harness("light", false);
  h2.fire({ key: "eido-theme", newValue: "sepia" });
  assert.equal(h2.attrs.get("data-pref"), "system");
  assert.equal(h2.attrs.get("data-theme"), "dark");
});

test("a hue from another tab shows here and writes nothing back, junk does not", () => {
  const h = harness();
  h.fire({ key: "eido-tide-hue", newValue: "210" });
  h.fire({ key: "eido-tide-hue", newValue: null });
  h.fire({ key: "eido-tide-hue", newValue: "warm" });
  assert.equal(h.getHue(), 210);
  assert.equal(h.style.get("--eco-hue"), "210");
  assert.deepEqual(h.stored, [], "the receiver stores nothing");
});

test("stale queued hue events settle: two local writes, no write back", () => {
  const writes = [];
  const queue = [];
  const tabs = [];
  const makeTab = () => {
    const tab = {};
    const store = (kind, key, value) => {
      writes.push([key, value]);
      for (const other of tabs) if (other !== tab) queue.push({ to: other, key, newValue: value });
    };
    Object.assign(tab, harness("system", true, { store, hue: 0 }));
    tabs.push(tab);
    return tab;
  };
  const a = makeTab();
  const b = makeTab();
  a.setHue(10);
  a.setHue(20);
  let rounds = 0;
  while (queue.length && rounds < 20) {
    rounds += 1;
    for (const ev of queue.splice(0)) ev.to.fire({ key: ev.key, newValue: ev.newValue });
  }
  assert.deepEqual(writes, [["eido-tide-hue", "10"], ["eido-tide-hue", "20"]],
    "the two local writes are the only persistent writes");
  assert.equal(queue.length, 0, "no events still queued");
  assert.equal(a.getHue(), 20);
  assert.equal(b.getHue(), 20);
  assert.equal(b.style.get("--eco-hue"), "20");
});

test("events from session storage or other keys act on nothing", () => {
  const h = harness("light");
  const before = h.repaints();
  h.fire({ key: "eido-theme", newValue: "dark", storageArea: { name: "session" } });
  h.fire({ key: "eido-condense", newValue: "dark" });
  h.fire({ key: "eido-tide-hue", newValue: "90", storageArea: { name: "session" } });
  assert.equal(h.attrs.get("data-pref"), "light");
  assert.equal(h.repaints(), before);
  assert.equal(h.getHue(), 0);
});
