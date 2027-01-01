import assert from "node:assert/strict";
import test from "node:test";
import { setupCondense, hashText } from "../src/condense.js";

// A stand-in document, reduced motion on, no panel: mounts settle each
// level at once, so the text can be read after every call.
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
const OPTS = { root: { querySelectorAll: () => [] }, panel: false, storage: false, params: false, header: "" };
function parts() {
  const el = { ...stubEl(), textContent: FULL, innerHTML: FULL, tagName: "P" };
  const data = { blocks: { [hashText(FULL)]: ["a b c", "a b", "a"] } };
  const calms = [];
  const reading = { blocks: [el], restless: 0, calm: (v) => calms.push(v), recount() {} };
  return { el, data, reading, calms };
}

test("a second mount while one is live returns null and changes nothing", (t) => {
  const { el, data, reading, calms } = parts();
  const cx = setupCondense(data, reading, OPTS);
  assert.ok(cx, "first handle mounts");
  t.after(() => cx.destroy());
  cx.setLevel(2);
  calms.length = 0;
  assert.equal(setupCondense(data, reading, OPTS), null);
  assert.equal(cx.level, 2);
  assert.equal(el.innerHTML, "a b");
  assert.deepEqual(calms, []);
});

test("a second mount on other passages also returns null", (t) => {
  const first = parts();
  const cx = setupCondense(first.data, first.reading, OPTS);
  assert.ok(cx, "first handle mounts");
  t.after(() => cx.destroy());
  const otherText = "seven eight nine ten eleven twelve";
  const el = { ...stubEl(), textContent: otherText, innerHTML: otherText, tagName: "P" };
  const data = { blocks: { [hashText(otherText)]: ["x y z", "x y", "x"] } };
  const reading = { blocks: [el], restless: 0, calm() {}, recount() {} };
  assert.equal(setupCondense(data, reading, OPTS), null);
  assert.equal(el.innerHTML, otherText);
});

test("mounting again after destroy works", (t) => {
  const { el, data, reading } = parts();
  const cx = setupCondense(data, reading, OPTS);
  assert.ok(cx, "first handle mounts");
  cx.setLevel(2);
  cx.destroy();
  assert.equal(el.innerHTML, FULL);
  const again = setupCondense(data, reading, OPTS);
  assert.ok(again, "second handle mounts after destroy");
  t.after(() => again.destroy());
  again.setLevel(1);
  assert.equal(again.level, 1);
  assert.equal(el.innerHTML, "a b c");
});

test("a repeat destroy does not free a later mount, and a no-passage mount blocks nothing", (t) => {
  const { el, data, reading } = parts();
  assert.equal(setupCondense({ blocks: {} }, reading, OPTS), null);
  const cx = setupCondense(data, reading, OPTS);
  assert.ok(cx, "mount after a no-passage null works");
  cx.destroy();
  const again = setupCondense(data, reading, OPTS);
  assert.ok(again, "mount after destroy works");
  t.after(() => again.destroy());
  cx.destroy();
  assert.equal(setupCondense(data, reading, OPTS), null);
  assert.equal(el.innerHTML, FULL);
});
