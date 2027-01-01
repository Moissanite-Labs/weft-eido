import test from "node:test";
import assert from "node:assert/strict";
import { meterFill, nextLevel, shouldWander } from "../src/condense.js";

test("ratchet helpers refuse a bad score or level instead of coercing it", () => {
  assert.throws(() => nextLevel(1, "0"), /level must be an integer/);
  assert.throws(() => nextLevel("1", 0), /restless must be a finite number/);
  assert.throws(() => nextLevel(1, 0.5), /level must be an integer/);
  assert.throws(() => nextLevel(1, -1), /level must be an integer/);
  assert.throws(() => nextLevel(1, 6), /level must be an integer/);
  assert.throws(() => meterFill(NaN, 0), /restless must be a finite number/);
  assert.throws(() => meterFill(0.15, 0.5), /level must be an integer/);
  assert.throws(() => shouldWander("1", 4), /restless must be a finite number/);
  assert.throws(() => shouldWander(1, "4"), /level must be an integer/);
});

test("nextLevel refuses a bad sinceMs or canFold instead of reading past it", () => {
  assert.throws(() => nextLevel(1, 0, "9999"), /sinceMs must be a number/);
  assert.throws(() => nextLevel(1, 0, NaN), /sinceMs must be a number/);
  assert.throws(() => nextLevel(1, 3, Infinity, { canFold: "false" }), /canFold must be a boolean/);
  assert.throws(() => nextLevel(1, 3, Infinity, { canfold: false }), /unknown option: canfold/);
  assert.throws(() => nextLevel(1, 0, Infinity, null), /options must be a plain object/);
});

test("meterFill refuses string options and mistyped keys", () => {
  assert.throws(() => meterFill(0.9, 1, { off: "false" }), /off must be a boolean/);
  assert.throws(() => meterFill(0, 4, { wandering: "false" }), /wandering must be a boolean/);
  assert.throws(() => meterFill(0.3, 4, { eli5: "false" }), /eli5 must be a boolean/);
  assert.throws(() => meterFill(0.3, 3, { canFold: "false" }), /canFold must be a boolean/);
  assert.throws(() => meterFill(0.15, 0, { of: true }), /unknown option: of/);
  assert.throws(() => meterFill(0.15, 0, null), /options must be a plain object/);
});

test("ratchet helpers keep their answers for sound inputs", () => {
  assert.equal(nextLevel(1, 0), 1);
  assert.equal(nextLevel(1, 3, Infinity, { canFold: false }), null);
  assert.equal(nextLevel(1, 0, -5), null, "a negative gap still means too soon");
  assert.equal(nextLevel(2, 0), 1, "a score past 1 still squeezes");
  assert.equal(shouldWander(1, 4), true);
  assert.equal(shouldWander(0.1, 4), false);
  assert.equal(meterFill(0.15, 0), 0.5);
  assert.equal(meterFill(2, 0), 1, "the meter still clamps a score past 1");
  assert.equal(meterFill(-1, 0), 0);
  assert.equal(meterFill(0.9, 1, { off: true }), 0);
  assert.equal(meterFill(0, 5), 1);
});
