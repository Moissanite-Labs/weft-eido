import test from "node:test";
import assert from "node:assert/strict";
import { skeleton, validateCondensed } from "../src/condense.js";

const data = { version: 1, blocks: {}, headings: {}, tldr: {}, eli5: {} };
const passage = { hash: "abcd1234", text: "Some passage text here." };

test("validateCondensed refuses bad options instead of dropping or switching them on", () => {
  assert.throws(() => validateCondensed(data, { strict: "false" }), /strict must be a boolean/);
  assert.throws(() => validateCondensed(data, { stric: true }), /unknown options option: stric/);
  assert.throws(() => validateCondensed(data, { against: "x" }), /against must be a plain object/);
  assert.throws(() => validateCondensed(data, { against: { passage: [] } }), /unknown against option: passage/);
  assert.throws(() => validateCondensed(data, null), /options must be a plain object/);
  assert.throws(() => validateCondensed(data, "strict"), /options must be a plain object/);
  assert.deepEqual(validateCondensed(data), []);
  assert.deepEqual(validateCondensed(data, { strict: true, against: null }), []);
});

test("validateCondensed refuses bad against lists instead of reading past them", () => {
  assert.throws(() => validateCondensed(data, { against: { passages: "abc" } }), /against\.passages must be an array/);
  assert.throws(() => validateCondensed(data, { against: { passages: [null] } }), /against\.passages entries must be objects/);
  assert.throws(() => validateCondensed(data, { against: { passages: [{ hash: 42, text: "x" }] } }), /against\.passages hash must be eight/);
  assert.throws(() => validateCondensed(data, { against: { passages: [{ hash: "abcd1234" }] } }), /against\.passages text must be a string/);
  assert.throws(() => validateCondensed(data, { against: { passages: [passage, passage] } }), /duplicate against\.passages hash/);
  assert.throws(() => validateCondensed(data, { against: { sectionIds: "ab" } }), /against\.sectionIds must be an array/);
  assert.throws(() => validateCondensed(data, { against: { sectionIds: [42] } }), /against\.sectionIds entries must be non-blank/);
  assert.throws(() => validateCondensed(data, { against: { sectionIds: ["a", "a"] } }), /duplicate against\.sectionIds entry/);
  assert.equal(validateCondensed(data, { against: { passages: [passage], sectionIds: ["intro"] }, strict: true }).length, 2);
  assert.deepEqual(validateCondensed(data, { against: {} }), []);
});

test("skeleton refuses bad lists instead of writing an undefined key", () => {
  assert.throws(() => skeleton("abc"), /passages must be an array/);
  assert.throws(() => skeleton(null), /passages must be an array/);
  assert.throws(() => skeleton([null]), /passages entries must be objects/);
  assert.throws(() => skeleton([{ hash: 42, text: "x" }]), /passages hash must be eight/);
  assert.throws(() => skeleton([{ hash: "", text: "x" }]), /passages hash must be eight/);
  assert.throws(() => skeleton([{ hash: "abcd1234" }]), /passages text must be a string/);
  assert.throws(() => skeleton([passage, { hash: "abcd1234", text: "Other text." }]), /duplicate passages hash/);
  assert.throws(() => skeleton([], "ab"), /sections must be an array/);
  assert.throws(() => skeleton([], null), /sections must be an array/);
  assert.throws(() => skeleton([], [null]), /sections entries must be objects/);
  assert.throws(() => skeleton([], [{ id: "intro" }]), /sections title must be a string/);
});

test("skeleton refuses bad options and still builds a sound skeleton", () => {
  assert.throws(() => skeleton([], [], { source: "false" }), /source must be a boolean/);
  assert.throws(() => skeleton([], [], { sorce: false }), /unknown options option: sorce/);
  assert.throws(() => skeleton([], [], null), /options must be a plain object/);
  const sk = skeleton([passage], [{ id: "intro", title: "Introduction" }]);
  assert.deepEqual(Object.keys(sk.blocks), ["abcd1234"]);
  assert.equal(sk.source.blocks.abcd1234, passage.text);
  assert.equal(sk.source.sections.intro, "Introduction");
  assert.equal("source" in skeleton([], [], { source: false }), false);
});
