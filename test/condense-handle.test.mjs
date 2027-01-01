import assert from "node:assert/strict";
import test from "node:test";
import { setupCondense, hashText } from "../src/condense.js";

// A stand-in document, reduced motion on, no panel: the handle mounts and
// settles each level at once, so the text can be read after every call.
const stubEl = () => ({
  className: "", innerHTML: "", textContent: "", style: {}, dataset: {}, hidden: false,
  after() {}, append() {}, appendChild() {}, remove() {}, setAttribute() {},
  getAttribute: () => null, addEventListener() {}, removeEventListener() {},
  querySelector: () => null, querySelectorAll: () => [],
  classList: { add() {}, remove() {}, toggle() {}, contains: () => false },
  getBoundingClientRect: () => ({ top: 0, bottom: 10, left: 0, right: 10, width: 10, height: 10 }),
});
globalThis.document = {
  createElement(tag) {
    if (tag === "template") {
      return { set innerHTML(v) { this._v = v; }, get innerHTML() { return this._v; }, content: { textContent: "a b c" } };
    }
    return stubEl();
  },
  querySelectorAll: () => [],
  querySelector: () => null,
  addEventListener() {},
  removeEventListener() {},
  documentElement: stubEl(),
  body: { append() {}, appendChild() {} },
};
globalThis.window = globalThis;
globalThis.location = { pathname: "/x", search: "" };
globalThis.innerWidth = 1000;
globalThis.innerHeight = 800;
globalThis.matchMedia = () => ({ matches: true, addEventListener() {}, removeEventListener() {} });
globalThis.addEventListener = () => {};
globalThis.removeEventListener = () => {};
globalThis.scrollBy = () => {};
globalThis.scrollTo = () => {};
globalThis.scrollX = 0;
globalThis.scrollY = 0;
globalThis.requestAnimationFrame = () => 1;
globalThis.cancelAnimationFrame = () => {};

const FULL = "one two three four five six";
function mount() {
  const el = { ...stubEl(), textContent: FULL, innerHTML: FULL, tagName: "P" };
  const data = { blocks: { [hashText(FULL)]: ["a b c", "a b", "a"] } };
  const calms = [];
  const reading = { blocks: [el], restless: 0, calm: (v) => calms.push(v), recount() {} };
  const cx = setupCondense(data, reading, {
    root: { querySelectorAll: () => [] }, panel: false, storage: false, params: false, header: "",
  });
  assert.ok(cx, "handle mounts");
  return { cx, el, calms };
}

test("setLevel takes integer levels and clamps them to the range", (t) => {
  const { cx, el, calms } = mount();
  t.after(() => cx.destroy());
  cx.setLevel(2);
  assert.equal(cx.level, 2);
  assert.equal(el.innerHTML, "a b");
  cx.setLevel(99);
  assert.equal(cx.level, 3);
  assert.equal(el.innerHTML, "a");
  cx.setLevel(-5);
  assert.equal(cx.level, 0);
  assert.equal(el.innerHTML, FULL);
  cx.setLevel(1);
  assert.equal(cx.level, 1);
  cx.reset();
  assert.equal(cx.level, 0);
  assert.equal(el.innerHTML, FULL);
  assert.deepEqual(calms, [0.2, 0.2, 0, 0.2, 0]);
});

test("setLevel refuses a non-integer and changes nothing", (t) => {
  const { cx, el, calms } = mount();
  t.after(() => cx.destroy());
  cx.setLevel(2);
  calms.length = 0;
  const bad = ["x", null, NaN, {}, undefined, "3", true, [2], 2.6, Infinity, -Infinity, 2n, Symbol("s")];
  for (const value of bad) {
    assert.throws(() => cx.setLevel(value), { name: "TypeError", message: /setLevel/ }, String(typeof value));
    assert.equal(cx.level, 2);
    assert.equal(el.innerHTML, "a b");
  }
  assert.deepEqual(calms, []);
});

test("setLevel and reset rest after destroy", (t) => {
  const { cx, el, calms } = mount();
  t.after(() => cx.destroy());
  cx.setLevel(2);
  cx.destroy();
  assert.equal(el.innerHTML, FULL);
  calms.length = 0;
  cx.setLevel(3);
  assert.equal(cx.level, 2);
  assert.equal(el.innerHTML, FULL);
  cx.reset();
  assert.equal(cx.level, 2);
  assert.equal(el.innerHTML, FULL);
  assert.deepEqual(calms, []);
});

test("a bad level after destroy rests, and destroy repeats safely", (t) => {
  const { cx, el, calms } = mount();
  t.after(() => cx.destroy());
  cx.setLevel(1);
  cx.destroy();
  calms.length = 0;
  cx.setLevel("x");
  assert.equal(cx.level, 1);
  assert.equal(el.innerHTML, FULL);
  assert.deepEqual(calms, []);
  cx.destroy();
  assert.equal(cx.level, 1);
  assert.equal(el.innerHTML, FULL);
});
