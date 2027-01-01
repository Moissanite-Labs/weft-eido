import assert from "node:assert/strict";
import test from "node:test";
import { clamp, rangeProgress } from "../src/research-explainer.js";

test("clamp rejects bounds that used to coerce or pass unchecked", () => {
  for (const min of ["0", true, null, undefined, Number.NaN, Number.NEGATIVE_INFINITY, [], {}]) {
    assert.throws(() => clamp(5, min, 10), /min must be a finite number/);
  }
  for (const max of ["10", true, null, undefined, Number.NaN, Number.POSITIVE_INFINITY, [], {}]) {
    assert.throws(() => clamp(5, 0, max), /max must be a finite number/);
  }
  for (const value of ["5", true, null, Number.NaN, Number.POSITIVE_INFINITY]) {
    assert.throws(() => clamp(value, 0, 10), /value must be a finite number/);
  }
});

test("clamp still clamps, and equal or inverted bounds keep their meaning", () => {
  assert.equal(clamp(15, 0, 10), 10);
  assert.equal(clamp(-1, 0, 10), 0);
  assert.equal(clamp(5, 0, 10), 5);
  assert.equal(clamp(5, 5, 5), 5);
  assert.throws(() => clamp(5, 10, 0), /min must be <= max/);
});

test("rangeProgress rejects a value or bound that used to coerce", () => {
  for (const value of ["5", true, null, [], Number.NaN, Number.POSITIVE_INFINITY]) {
    assert.throws(() => rangeProgress(value, 0, 10), /value must be a finite number/);
  }
  assert.throws(() => rangeProgress(5, "0", 10), /min must be a finite number/);
  assert.throws(() => rangeProgress(5, Number.NEGATIVE_INFINITY, 10), /min must be a finite number/);
  assert.throws(() => rangeProgress(5, 0, "10"), /max must be a finite number/);
  assert.throws(() => rangeProgress(5, 0, Number.POSITIVE_INFINITY), /max must be a finite number/);
  assert.throws(() => rangeProgress(5, 10, 10), /min must be < max/);
});

test("rangeProgress reads right on a huge finite span", () => {
  assert.equal(rangeProgress(5, 0, 10), 50);
  assert.equal(rangeProgress(-1, 0, 10), 0);
  assert.equal(rangeProgress(11, 0, 10), 100);
  assert.equal(rangeProgress(0, -1e308, 1e308), 50);
  assert.equal(rangeProgress(1e308, -1e308, 1e308), 100);
  assert.equal(rangeProgress(-1e308, -1e308, 1e308), 0);
  assert.equal(rangeProgress(5e307, -1e308, 1e308), 75);
});
