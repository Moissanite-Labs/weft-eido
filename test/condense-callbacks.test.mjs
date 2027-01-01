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

const FULL1 = "one two three four five six";
const FULL2 = "seven eight nine ten eleven twelve";
function mount(reading) {
  document.documentElement.dataset = {};
  const el1 = { ...stubEl(), textContent: FULL1, innerHTML: FULL1, tagName: "P" };
  const el2 = { ...stubEl(), textContent: FULL2, innerHTML: FULL2, tagName: "P" };
  const data = { blocks: {
    [hashText(FULL1)]: ["a b c", "a b", "a"],
    [hashText(FULL2)]: ["d e f", "d e", "d"],
  } };
  const cx = setupCondense(data, { blocks: [el1, el2], restless: 0, ...reading }, {
    root: { querySelectorAll: () => [] }, panel: false, storage: false, params: false, header: "",
  });
  assert.ok(cx, "handle mounts");
  return { cx, el1, el2 };
}

test("a throwing recount does not stop passages settling", (t) => {
  const recounts = [];
  const { cx, el1, el2 } = mount({
    calm() {},
    recount(el) { recounts.push(el); throw new Error("recount boom"); },
  });
  t.after(() => cx.destroy());
  cx.setLevel(2);
  assert.equal(cx.level, 2);
  assert.equal(el1.innerHTML, "a b");
  assert.equal(el2.innerHTML, "d e");
  assert.deepEqual(recounts, [el1, el2]);
});

test("a throwing recount does not stop destroy restoring the page", (t) => {
  let armed = false;
  const recounts = [];
  const { cx, el1, el2 } = mount({
    calm() {},
    recount(el) { recounts.push(el); if (armed && el === el1) throw new Error("recount boom"); },
  });
  t.after(() => cx.destroy());
  cx.setLevel(2);
  armed = true;
  recounts.length = 0;
  cx.destroy();
  assert.equal(el1.innerHTML, FULL1);
  assert.equal(el2.innerHTML, FULL2);
  assert.equal(el2.dataset.cx, undefined);
  assert.deepEqual(recounts, [el1, el2]);
  assert.equal(document.documentElement.dataset.condense, undefined);
  cx.destroy();
  assert.equal(el2.innerHTML, FULL2);
});

test("a throwing calm does not stop the level change", (t) => {
  const { cx, el1, el2 } = mount({
    calm() { throw new Error("calm boom"); },
    recount() {},
  });
  t.after(() => cx.destroy());
  cx.setLevel(2);
  assert.equal(cx.level, 2);
  assert.equal(el1.innerHTML, "a b");
  assert.equal(el2.innerHTML, "d e");
  cx.reset();
  assert.equal(cx.level, 0);
  assert.equal(el1.innerHTML, FULL1);
  assert.equal(el2.innerHTML, FULL2);
});

test("mounting again after destroy works with throwing callbacks", (t) => {
  const first = mount({
    calm() { throw new Error("calm boom"); },
    recount() { throw new Error("recount boom"); },
  });
  first.cx.setLevel(2);
  first.cx.destroy();
  assert.equal(first.el1.innerHTML, FULL1);
  assert.equal(first.el2.innerHTML, FULL2);
  const second = mount({
    calm() { throw new Error("calm boom"); },
    recount() { throw new Error("recount boom"); },
  });
  t.after(() => second.cx.destroy());
  second.cx.setLevel(1);
  assert.equal(second.cx.level, 1);
  assert.equal(second.el1.innerHTML, "a b c");
  assert.equal(second.el2.innerHTML, "d e f");
});
