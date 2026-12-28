// Cross-tab theme and hue sync (#137, proposals 1 and 2).
// The page runs in a browser, so this replays the real theme functions from
// site/assets/loom.js with fake storage events.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const js = fs.readFileSync(path.join(repo, "site", "assets", "loom.js"), "utf8");

function harness(startPref = "system", systemLight = true) {
  const start = js.indexOf("const THEMES");
  const end = js.indexOf("\nasync function copyText", start);
  assert.ok(start >= 0 && end > start, "theme functions found in loom.js");
  const src = js.slice(start, end);
  const attrs = new Map([["data-pref", startPref]]);
  const root = {
    getAttribute: (k) => attrs.get(k) ?? null,
    setAttribute: (k, v) => attrs.set(k, v),
  };
  const btn = {
    textContent: "",
    labels: new Map(),
    setAttribute(k, v) { this.labels.set(k, v); },
    getBoundingClientRect: () => ({ left: 0, top: 0, width: 10, height: 10 }),
  };
  const handlers = { document: {}, window: {} };
  const document = {
    querySelectorAll: () => [btn],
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
  const store = (kind, key, value) => stored.push([kind, key, value]);
  const hues = [];
  const setHue = (deg) => hues.push(deg);
  const ripple = () => {};
  const initTheme = new Function(
    "root", "document", "window", "lightMQ", "refreshPalette", "store", "setHue", "ripple",
    `${src}; return initTheme;`,
  )(root, document, window, lightMQ, refreshPalette, store, setHue, ripple);
  initTheme();
  const fire = (ev) => handlers.window.storage({ storageArea: localStorage, ...ev });
  const click = () => handlers.document.click({ target: { closest: () => btn } });
  return { attrs, btn, fire, click, stored, hues, localStorage, repaints: () => repaints };
}

test("a theme chosen in another tab applies here, and the next press cycles from it", () => {
  const h = harness("light");
  h.fire({ key: "eido-theme", newValue: "dark" });
  assert.equal(h.attrs.get("data-pref"), "dark");
  assert.equal(h.attrs.get("data-theme"), "dark");
  assert.equal(h.btn.textContent, "dark");
  assert.equal(h.btn.labels.get("aria-label"), "Theme: dark. Activate to change.");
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

test("a hue from another tab goes through setHue, junk does not", () => {
  const h = harness();
  h.fire({ key: "eido-tide-hue", newValue: "210" });
  h.fire({ key: "eido-tide-hue", newValue: null });
  h.fire({ key: "eido-tide-hue", newValue: "warm" });
  assert.deepEqual(h.hues, [210]);
});

test("events from session storage or other keys act on nothing", () => {
  const h = harness("light");
  const before = h.repaints();
  h.fire({ key: "eido-theme", newValue: "dark", storageArea: { name: "session" } });
  h.fire({ key: "eido-condense", newValue: "dark" });
  h.fire({ key: "eido-tide-hue", newValue: "90", storageArea: { name: "session" } });
  assert.equal(h.attrs.get("data-pref"), "light");
  assert.equal(h.repaints(), before);
  assert.deepEqual(h.hues, []);
});
