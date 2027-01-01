import test from "node:test";
import assert from "node:assert/strict";
import { countWords, hashText, keepers, normalizeText, wordKey } from "../src/condense.js";

test("normalizeText and hashText refuse a missing text instead of hashing the word null", () => {
  assert.throws(() => normalizeText(null), /normalizeText text must be a string/);
  assert.throws(() => normalizeText(undefined), /normalizeText text must be a string/);
  assert.throws(() => normalizeText(123), /normalizeText text must be a string/);
  assert.throws(() => normalizeText({}), /normalizeText text must be a string/);
  assert.throws(() => hashText(null), /hashText text must be a string/);
  assert.throws(() => hashText(0), /hashText text must be a string/);
  assert.equal(normalizeText("  a \n b "), "a b");
  assert.equal(hashText("null"), "77074ba4");
  assert.equal(hashText(""), "811c9dc5");
});

test("countWords refuses a non-string instead of counting its coercion", () => {
  assert.throws(() => countWords(null), /countWords text must be a string/);
  assert.throws(() => countWords(undefined), /countWords text must be a string/);
  assert.throws(() => countWords({}), /countWords text must be a string/);
  assert.equal(countWords("one two  three"), 3);
  assert.equal(countWords(""), 0);
});

test("wordKey refuses a non-string instead of keying its coercion", () => {
  assert.throws(() => wordKey(null), /wordKey text must be a string/);
  assert.throws(() => wordKey(123), /wordKey text must be a string/);
  assert.throws(() => wordKey({}), /wordKey text must be a string/);
  assert.equal(wordKey("Model,"), "model");
  assert.equal(wordKey("→"), "→");
});

test("keepers refuses a string or a non-string entry instead of reading past them", () => {
  assert.throws(() => keepers("abc", ["a"]), /keepers first argument must be an array of strings/);
  assert.throws(() => keepers(["a"], "ac"), /keepers second argument must be an array of strings/);
  assert.throws(() => keepers(null, []), /keepers first argument must be an array of strings/);
  assert.throws(() => keepers([1, 2], ["2"]), /keepers first argument entries must be strings/);
  assert.throws(() => keepers(["a"], [null]), /keepers second argument entries must be strings/);
  const [ka, kb] = keepers(["a", "b", "c"], ["a", "c"]);
  assert.deepEqual([...ka], [0, 2]);
  assert.deepEqual([...kb], [0, 1]);
  assert.deepEqual(keepers([], []).map((s) => s.size), [0, 0]);
});
