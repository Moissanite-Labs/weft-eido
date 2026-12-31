import assert from "node:assert/strict";
import test from "node:test";
import { setupReadingWeave, attention } from "../src/reading-weave.js";

// A stand-in document, panel and motion off: the handle can be mounted,
// destroyed, and remounted, and the shared score read after every call.
const stubEl = (text = "") => {
  let reads = 0;
  const el = {
    className: "", innerHTML: "", dataset: {}, hidden: false, width: 0, height: 0,
    style: { removeProperty() {}, setProperty() {} },
    after() {}, append() {}, appendChild() {}, remove() {}, setAttribute() {}, normalize() {},
    getAttribute: () => null, addEventListener() {}, removeEventListener() {},
    querySelector: () => null, querySelectorAll: () => [], closest: () => null,
    classList: { add() {}, remove() {}, toggle() {}, contains: () => false },
    getBoundingClientRect: () => ({ top: 0, bottom: 10, left: 0, right: 10, width: 10, height: 10 }),
    getContext: () => null,
    get textReads() { return reads; },
  };
  Object.defineProperty(el, "textContent", {
    get() { reads++; return text; },
    set(v) { text = v; },
  });
  return el;
};
const blocks = [0, 1, 2].map(() => stubEl("one two three four five six seven eight"));
globalThis.Element = class {};
globalThis.IntersectionObserver = class { observe() {} disconnect() {} };
globalThis.document = {
  createElement: () => stubEl(),
  querySelectorAll: () => [], querySelector: () => null,
  addEventListener() {}, removeEventListener() {},
  documentElement: stubEl(),
  body: { append() {}, appendChild() {} },
  defaultView: globalThis,
};
globalThis.window = globalThis;
globalThis.location = { pathname: "/x", search: "" };
globalThis.innerWidth = 1000;
globalThis.innerHeight = 800;
globalThis.scrollX = 0;
globalThis.scrollY = 0;
globalThis.matchMedia = () => ({ matches: true, addEventListener() {}, removeEventListener() {} });
globalThis.addEventListener = () => {};
globalThis.removeEventListener = () => {};
globalThis.requestAnimationFrame = () => 1;
globalThis.cancelAnimationFrame = () => {};
const OPTS = { root: { querySelectorAll: () => blocks }, panel: false, motion: false, storage: false, params: false };

test("pin and calm rest after destroy, and the last values still answer", (t) => {
  const h = setupReadingWeave(OPTS);
  assert.ok(h, "handle mounts");
  t.after(() => h.destroy());
  h.pin(0.8);
  assert.equal(h.restless, 0.8);
  assert.equal(attention.restless, 0.8);
  h.pin(null);
  h.destroy();
  assert.equal(attention.restless, 0);
  h.calm(0.5);
  assert.equal(h.restless, 0.8);
  assert.equal(attention.restless, 0);
  h.pin(0.9);
  assert.equal(h.restless, 0.8);
  assert.equal(attention.restless, 0);
  assert.equal(h.blocks.length, 3);
  assert.deepEqual(h.stats, { skippedWords: 0, readWords: 0, jumps: 0, flips: 0 });
});

test("recount rests after destroy and reads no block text", (t) => {
  const h = setupReadingWeave(OPTS);
  assert.ok(h, "handle mounts");
  t.after(() => h.destroy());
  const before = blocks[0].textReads;
  h.recount(blocks[0]);
  assert.ok(blocks[0].textReads > before, "live recount reads the block");
  h.destroy();
  const atDestroy = blocks[0].textReads;
  h.recount(blocks[0]);
  assert.equal(blocks[0].textReads, atDestroy);
});

test("mounting again after destroy works, and the old handle cannot move the new score", (t) => {
  const old = setupReadingWeave(OPTS);
  assert.ok(old, "first handle mounts");
  old.pin(0.8);
  old.destroy();
  const live = setupReadingWeave(OPTS);
  assert.ok(live, "second handle mounts after destroy");
  t.after(() => live.destroy());
  live.pin(0.2);
  assert.equal(attention.restless, 0.2);
  old.pin(0.95);
  old.pin(null);
  old.calm(0);
  assert.equal(old.restless, 0.8);
  assert.equal(live.restless, 0.2);
  assert.equal(attention.restless, 0.2);
});

test("a second destroy is safe and does not free a later mount", (t) => {
  const old = setupReadingWeave(OPTS);
  assert.ok(old, "first handle mounts");
  old.destroy();
  const live = setupReadingWeave(OPTS);
  assert.ok(live, "second handle mounts after destroy");
  t.after(() => live.destroy());
  old.destroy();
  assert.equal(setupReadingWeave(OPTS), null);
  live.pin(0.3);
  assert.equal(attention.restless, 0.3);
});
