// Unfold reveal (#142). The unfold code runs in a browser, so this replays
// the shipped section with stand-ins for the observers and elements.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const js = fs.readFileSync(path.join(repo, "site", "assets", "loom.js"), "utf8");
const start = js.indexOf("const UNIT =");
const end = js.indexOf("\nfunction startFront(", start);
assert.ok(start >= 0 && end > start, "unfold section found in loom.js");
const body = js.slice(start, end);

function element(id, parent, unitEl = true) {
  const attrs = new Map();
  return {
    id,
    nodeType: 1,
    parentElement: parent,
    children: [],
    unitEl,
    matches(sel) { return sel === "ul, ol" ? false : this.unitEl; },
    closest() { return null; },
    querySelectorAll() { return this.found ?? []; },
    contains() { return true; },
    getClientRects() { return [{}]; },
    getBoundingClientRect() { return { width: 100, height: 40, top: 0, bottom: 40 }; },
    setAttribute(k, v) { attrs.set(k, v); },
    getAttribute(k) { return attrs.has(k) ? attrs.get(k) : null; },
    removeAttribute(k) { attrs.delete(k); },
    style: { removeProperty() {} },
  };
}

function harness() {
  const main = element("main", null, false);
  const a = element("a", main);
  const b = element("b", main);
  b.found = [b];
  main.found = [a];
  const ioInstances = [];
  const moInstances = [];
  class FakeIO {
    constructor(cb) { this.cb = cb; this.observed = new Set(); ioInstances.push(this); }
    observe(el) { this.observed.add(el); }
    unobserve(el) { this.observed.delete(el); }
  }
  class FakeMO {
    constructor(cb) { this.cb = cb; this.disconnected = false; moInstances.push(this); }
    observe() {}
    disconnect() { this.disconnected = true; }
  }
  const listeners = {};
  const window = {
    IntersectionObserver: FakeIO,
    innerHeight: 800,
    addEventListener(type, fn) { listeners[type] = fn; },
  };
  const document = { addEventListener(type, fn) { listeners[type] = fn; } };
  const root = { classList: { add() {}, remove() {} } };
  const api = new Function(
    "window", "document", "root", "reduced", "kick", "IntersectionObserver", "MutationObserver", "genesis",
    `${body}; return { addUnit, revealAll, initUnfold, state: () => ({ unfoldOn, pendingEntry, units }), genesis: () => genesis };`,
  )(window, document, root, () => false, () => {}, FakeIO, FakeMO, { h1: a });
  api.initUnfold(main, new Set());
  return { main, a, b, api, listeners, io: ioInstances[0], mo: moInstances[0] };
}

test("revealAll ends unfolding, so a later block does not hide", () => {
  const { a, b, api, io, mo } = harness();
  assert.equal(a.getAttribute("data-u"), "", "the first block starts pending");
  io.cb([{ target: a, boundingClientRect: { width: 100, height: 40 }, isIntersecting: true }]);
  assert.equal(api.state().pendingEntry.length, 1);
  api.revealAll();
  assert.equal(a.getAttribute("data-u"), null, "the pending block shows");
  assert.equal(api.state().unfoldOn, false);
  assert.equal(api.state().pendingEntry.length, 0, "the pending queue clears");
  assert.equal(mo.disconnected, true, "the mutation observer disconnects");
  assert.equal(api.genesis(), null, "the genesis bits drop");
  mo.cb([{ addedNodes: [b] }]);
  assert.equal(b.getAttribute("data-u"), null, "a block added after the reveal stays shown");
  api.addUnit(b);
  assert.equal(b.getAttribute("data-u"), null, "addUnit rests while unfolding is off");
});

test("the beforeprint handler ends unfolding too", () => {
  const { b, api, listeners, mo } = harness();
  listeners.beforeprint();
  assert.equal(api.state().unfoldOn, false);
  assert.equal(mo.disconnected, true);
  mo.cb([{ addedNodes: [b] }]);
  assert.equal(b.getAttribute("data-u"), null);
});

test("focus inside a pending block still finishes it at once", () => {
  const { a, api, listeners } = harness();
  const link = element("link", a, false);
  listeners.focusin({ target: link });
  assert.equal(a.getAttribute("data-u"), null);
  assert.equal(api.state().units.has(a), false);
});

test("print unhides pending and front blocks in the stylesheet", () => {
  const css = fs.readFileSync(path.join(repo, "site", "assets", "site.css"), "utf8");
  const front = css.indexOf('html.loom-unfold [data-u="front"]');
  const print = css.indexOf("@media print", front);
  assert.ok(front >= 0 && print > front, "the print rule follows the mask rule it overrides");
  const block = css.slice(print, css.indexOf("\n}\n", print));
  assert.match(block, /html\.loom-pending main#main \{ opacity: 1; \}/);
  assert.match(block, /html\.loom-unfold \[data-u\] \{ opacity: 1; -webkit-mask-image: none; mask-image: none; \}/);
});
