import assert from "node:assert/strict";
import test from "node:test";
import { setupCondense } from "../src/condense.js";

// No document in Node: a call that passes the door returns null here.
// A wrong shape must throw before that, naming the field.
const el = { textContent: "one two three four five six", innerHTML: "one two three four five six" };
const data = { blocks: { c595917d: ["a b c", "a b", "a"] } };
const reading = { blocks: [el], restless: 0, calm() {}, recount() {} };

test("setupCondense data shape is checked, null still returns null", () => {
  assert.equal(setupCondense(null, reading), null);
  assert.equal(setupCondense(undefined, reading), null);
  assert.equal(setupCondense(data, reading), null);
  for (const bad of ["x", [], {}, { blocks: null }, { blocks: [] }, { blocks: "x" }]) {
    assert.throws(() => setupCondense(bad, reading), TypeError, JSON.stringify(bad));
  }
  assert.throws(() => setupCondense({ blocks: null }, reading), /data\.blocks/);
});

test("setupCondense data map values are checked", () => {
  assert.throws(() => setupCondense({ blocks: { abc: [1, 2, 3] } }, reading), /data\.blocks\["abc"\]/);
  assert.throws(() => setupCondense({ blocks: { abc: ["a", "b"] } }, reading), TypeError);
  assert.throws(() => setupCondense({ ...data, headings: "x" }, reading), /data\.headings/);
  assert.throws(() => setupCondense({ ...data, headings: { intro: ["a"] } }, reading), /data\.headings\["intro"\]/);
  assert.throws(() => setupCondense({ ...data, tldr: { intro: 3 } }, reading), /data\.tldr\["intro"\]/);
  assert.throws(() => setupCondense({ ...data, eli5: [] }, reading), /data\.eli5/);
  const full = { ...data, headings: { intro: ["a", "b", "c", "d", "e"] }, tldr: { intro: "a" }, eli5: { intro: "b" } };
  assert.equal(setupCondense(full, reading), null);
});

test("setupCondense reading shape is checked, null still returns null", () => {
  assert.equal(setupCondense(data, null), null);
  assert.equal(setupCondense(data, undefined), null);
  for (const bad of ["x", {}, { blocks: "abc" }, { blocks: {} }]) {
    assert.throws(() => setupCondense(data, bad), TypeError, JSON.stringify(bad));
  }
  assert.throws(() => setupCondense(data, { blocks: "abc" }), /reading\.blocks must be an array/);
  for (const entry of [null, "text", {}, { textContent: "a" }, { innerHTML: "a" }]) {
    assert.throws(() => setupCondense(data, { blocks: [entry] }), /reading\.blocks entries/);
  }
  assert.throws(() => setupCondense(data, { blocks: [el, el] }), /duplicate/);
});

test("setupCondense reading callbacks and score are checked", () => {
  assert.throws(() => setupCondense(data, { blocks: [el], calm: "x" }), /reading\.calm/);
  assert.throws(() => setupCondense(data, { blocks: [el], recount: "x" }), /reading\.recount/);
  assert.throws(() => setupCondense(data, { blocks: [el], restless: "0.9" }), /reading\.restless/);
  assert.throws(() => setupCondense(data, { blocks: [el], restless: NaN }), /reading\.restless/);
  assert.equal(setupCondense(data, { blocks: [] }), null);
});
