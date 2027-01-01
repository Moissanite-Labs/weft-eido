import test from "node:test";
import assert from "node:assert/strict";
import { setupReadingWeave } from "../src/reading-weave.js";

// No document in Node: valid options return null, bad options throw first.
delete globalThis.document;

test("options must be a plain object with known keys", () => {
  assert.equal(setupReadingWeave(), null);
  assert.equal(setupReadingWeave({}), null);
  for (const bad of [null, "x", [], 123, () => {}]) {
    assert.throws(() => setupReadingWeave(bad), /options must be a plain object/);
  }
  assert.throws(() => setupReadingWeave({ wordPerSecond: 5 }), /unknown option: wordPerSecond/);
  assert.throws(() => setupReadingWeave({ motions: false }), /unknown option: motions/);
});

test("boolean, selector, storage, and callback options carry their types", () => {
  assert.throws(() => setupReadingWeave({ motion: "false" }), /motion must be a boolean/);
  assert.throws(() => setupReadingWeave({ params: "false" }), /params must be a boolean/);
  assert.throws(() => setupReadingWeave({ blocks: 123 }), /blocks must be a non-empty string/);
  assert.throws(() => setupReadingWeave({ skip: "  " }), /skip must be a non-empty string/);
  assert.throws(() => setupReadingWeave({ drift: null }), /drift must be a non-empty string/);
  assert.throws(() => setupReadingWeave({ storage: 123 }), /storage must be false or a non-empty string/);
  assert.throws(() => setupReadingWeave({ storage: true }), /storage must be false or a non-empty string/);
  assert.throws(() => setupReadingWeave({ storage: "" }), /storage must be false or a non-empty string/);
  assert.throws(() => setupReadingWeave({ onChange: "x" }), /onChange must be a function/);
  assert.equal(setupReadingWeave({ motion: false, panel: false, storage: false, params: false }), null);
  assert.equal(setupReadingWeave({ storage: "my-weave", onChange: () => {} }), null);
});

test("root, scroller, and panel must carry element shapes", () => {
  globalThis.Element = class Element {};
  const el = new globalThis.Element();
  assert.throws(() => setupReadingWeave({ root: "box" }), /root must be an element or document/);
  assert.throws(() => setupReadingWeave({ root: 123 }), /root must be an element or document/);
  assert.throws(() => setupReadingWeave({ scroller: "box" }), /scroller must be an element/);
  assert.throws(() => setupReadingWeave({ panel: 123 }), /panel must be a boolean or an element/);
  assert.throws(() => setupReadingWeave({ panel: "false" }), /panel must be a boolean or an element/);
  assert.equal(setupReadingWeave({ root: { querySelectorAll: () => [] } }), null);
  assert.equal(setupReadingWeave({ root: null, scroller: null, panel: true }), null);
  assert.equal(setupReadingWeave({ scroller: el, panel: el }), null);
  delete globalThis.Element;
});

test("a full valid option set passes the door", () => {
  globalThis.Element = class Element {};
  const el = new globalThis.Element();
  assert.equal(setupReadingWeave({
    root: { querySelectorAll: () => [] },
    scroller: el,
    blocks: "main p",
    skip: "pre, code",
    drift: "nav a",
    motion: false,
    panel: el,
    storage: false,
    params: false,
    onChange: () => {},
  }), null);
  delete globalThis.Element;
});

test("the no-argument call mounts with the defaults applied", () => {
  const selectors = [];
  const storeKeys = [];
  class FakeEl {
    constructor() {
      this.classList = { add() {}, remove() {}, toggle() {} };
      this.style = { setProperty() {}, removeProperty() {} };
      this.children = {};
    }
    setAttribute() {}
    append() {}
    remove() {}
    focus() {}
    addEventListener() {}
    removeEventListener() {}
    closest() { return null; }
    querySelector(s) { return this.leaf ? null : (this.children[s] ??= new FakeEl()); }
    getContext() { return null; }
    getBoundingClientRect() { return { left: 0, top: 0, width: 100, height: 20, bottom: 20 }; }
  }
  const blocks = [0, 1, 2].map(() => {
    const el = new FakeEl();
    el.leaf = true;
    el.textContent = "one two three four five six";
    return el;
  });
  const win = {
    scrollX: 0, scrollY: 0, innerWidth: 1000, innerHeight: 800,
    location: { search: "" },
    matchMedia: () => ({ matches: true, addEventListener() {}, removeEventListener() {} }),
    localStorage: {
      getItem(k) { storeKeys.push(k); return null; },
      setItem(k) { storeKeys.push(k); },
      removeItem(k) { storeKeys.push(k); },
    },
    addEventListener() {},
    removeEventListener() {},
    getComputedStyle: () => ({ position: "static", getPropertyValue: () => " " }),
  };
  globalThis.Element = FakeEl;
  globalThis.window = win;
  globalThis.document = {
    defaultView: win,
    documentElement: new FakeEl(),
    body: new FakeEl(),
    activeElement: null,
    createElement: () => new FakeEl(),
    createTextNode: (t) => ({ textContent: t }),
    querySelectorAll(s) {
      selectors.push(s);
      return s === "main :is(p, li)" ? blocks : [];
    },
  };
  globalThis.IntersectionObserver = class { observe() {} disconnect() {} };
  globalThis.requestAnimationFrame = () => 1;
  globalThis.cancelAnimationFrame = () => {};
  try {
    const handle = setupReadingWeave();
    assert.notEqual(handle, null);
    assert.equal(handle.blocks.length, 3);
    assert.ok(selectors.includes("main :is(p, li)"));
    assert.ok(selectors.includes("header a, nav a, footer a, .btn, [data-eido-drift]"));
    assert.ok(storeKeys.includes("eido-weave-off"));
    assert.ok(storeKeys.includes("eido-weave-min"));
    handle.destroy();
  } finally {
    delete globalThis.document;
    delete globalThis.window;
    delete globalThis.Element;
    delete globalThis.IntersectionObserver;
    delete globalThis.requestAnimationFrame;
    delete globalThis.cancelAnimationFrame;
  }
});
