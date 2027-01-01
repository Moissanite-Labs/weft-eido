import assert from "node:assert/strict";
import test from "node:test";
import { formatMetric } from "../src/research-explainer.js";

test("formatMetric precision must be an integer in range", () => {
  assert.equal(formatMetric(1.2345, { precision: 2 }), "1.23");
  assert.equal(formatMetric(1.2345, { precision: 0 }), "1");
  assert.equal(formatMetric(1.23456), "1.235");
  assert.equal(formatMetric(1.23456, { precision: null }), "1.235");
  assert.equal(formatMetric(1.23456, { precision: undefined }), "1.235");
  for (const precision of [2.5, -1, 101, Number.NaN, "2", true, {}]) {
    assert.throws(
      () => formatMetric(1.2345, { precision }),
      /formatMetric: precision must be an integer between 0 and 100/,
      `precision ${String(precision)}`,
    );
  }
  // Options are checked before the value, so a bad call fails the
  // same way for a non-finite value.
  assert.throws(() => formatMetric(Number.NaN, { precision: -1 }), /precision/);
  assert.equal(formatMetric(Number.NaN, { precision: 2 }), "n/a");
  assert.equal(formatMetric(Number.POSITIVE_INFINITY), "n/a");
});

test("formatMetric options must be a plain object with known keys", () => {
  assert.equal(formatMetric(1.2, null), "1.200");
  assert.equal(formatMetric(1.2, undefined), "1.200");
  assert.equal(formatMetric(1.2, {}), "1.200");
  for (const options of ["x", 5, true, []]) {
    assert.throws(() => formatMetric(1.2, options), /options must be a plain object/);
  }
  assert.throws(
    () => formatMetric(1.23456, { precison: 2 }),
    /unknown option precison; known options are precision, signed, suffix/,
  );
  assert.throws(() => formatMetric(1.2, { precison: 2, singed: true }), /unknown options/);
  // A hidden key and a symbol key stay ignored.
  const hidden = {};
  Object.defineProperty(hidden, "precison", { value: 2, enumerable: false });
  assert.equal(formatMetric(1.23456, hidden), "1.235");
  assert.equal(formatMetric(1.23456, { [Symbol("precison")]: 2 }), "1.235");
});

test("formatMetric signed and suffix keep their types", () => {
  assert.equal(formatMetric(1.2, { signed: true }), "+1.200");
  assert.equal(formatMetric(1.2, { signed: false }), "1.200");
  assert.equal(formatMetric(1.2, { signed: null }), "1.200");
  assert.equal(formatMetric(1.2, { suffix: " ms" }), "1.200 ms");
  assert.equal(formatMetric(-1.2, { suffix: " ms" }), "-1.200 ms");
  assert.equal(formatMetric(1.2, { suffix: null }), "1.200");
  for (const signed of ["yes", 1, 0, {}]) {
    assert.throws(() => formatMetric(1.2, { signed }), /signed must be a boolean/);
  }
  for (const suffix of [5, true, {}, []]) {
    assert.throws(() => formatMetric(1.2, { suffix }), /suffix must be a string/);
  }
});

test("formatMetric prints no minus sign on a value that rounds to zero", () => {
  assert.equal(formatMetric(-0.4, { precision: 0 }), "0");
  assert.equal(formatMetric(-0.0004, { precision: 3 }), "0.000");
  assert.equal(formatMetric(-0.00004, { precision: 3 }), "0.000");
  assert.equal(formatMetric(-0.0006, { precision: 3 }), "-0.001");
  assert.equal(formatMetric(-0.6, { precision: 0 }), "-1");
  assert.equal(formatMetric(0, { signed: true }), "+0.000");
  assert.equal(formatMetric(-0.0004, { precision: 3, signed: true }), "+0.000");
  assert.equal(formatMetric(-2, { signed: true }), "-2.000");
});
