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
