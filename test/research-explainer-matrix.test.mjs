import assert from "node:assert/strict";
import test from "node:test";
import {
  coreDrift,
  formatMetric,
  matrixDisplacement,
} from "../src/research-explainer.js";

// The frozen-core readout prints coreDrift at six decimal places, so a
// false zero reads exactly like a core that never moved. These tests
// pin the checks that keep a bad shape, a bad entry, or a bad row
// count from becoming a reading.

test("both norms refuse mismatched shapes, naming the function", () => {
  const cases = [
    [null, [[1]]],
    [[[1]], "x"],
    [[null], [null]],
    [[[1], [1]], [[1]]],
    [[[1]], [[1], [1]]],
    [[[1]], [[1, 999]]],
    [[[1, 999]], [[1]]],
  ];
  for (const [before, after] of cases) {
    assert.throws(
      () => matrixDisplacement(before, after),
      /matrixDisplacement:/,
      `displacement ${JSON.stringify(before)}`,
    );
    assert.throws(
      () => coreDrift(before, after, 1),
      /coreDrift:/,
      `core ${JSON.stringify(before)}`,
    );
  }
  assert.equal(matrixDisplacement([], []), 0);
  assert.equal(matrixDisplacement([[]], [[]]), 0);
  assert.equal(coreDrift([], [], 0), 0);
});

test("both norms refuse entries that are not finite numbers, by position", () => {
  const bad = [NaN, Infinity, -Infinity, "1", null, undefined, true, {}];
  for (const value of bad) {
    assert.throws(
      () => matrixDisplacement([[0, value]], [[0, 0]]),
      /matrixDisplacement: before\[0\]\[1\] must be a finite number/,
      `before ${String(value)}`,
    );
    assert.throws(
      () => coreDrift([[0, 0]], [[0, value]], 1),
      /coreDrift: after\[0\]\[1\] must be a finite number/,
      `after ${String(value)}`,
    );
  }
  // Identical infinities used to read NaN, since Infinity - Infinity
  // is NaN. They fail by position now.
  assert.throws(
    () => matrixDisplacement([[Infinity]], [[Infinity]]),
    /before\[0\]\[0\]/,
  );
});

test("coreRows must be an integer in range, so no false zero", () => {
  const before = [
    [1],
    [1],
  ];
  const after = [
    [9],
    [9],
  ];
  for (const coreRows of [0.9, -1, 3, 99, NaN, Infinity, "1", null, true, undefined]) {
    assert.throws(
      () => coreDrift(before, after, coreRows),
      /coreDrift: coreRows must be an integer between 0 and 2/,
      `coreRows ${String(coreRows)}`,
    );
  }
  // An explicit 0 means no core and reads 0. One row reads that row
  // only, and both rows read both.
  assert.equal(coreDrift(before, after, 0), 0);
  assert.equal(coreDrift(before, after, 1), 8);
  assert.equal(
    coreDrift(before, after, 2),
    Math.hypot(8, 8),
  );
  assert.equal(
    formatMetric(coreDrift([[1], [1]], [[1], [9]], 1), { precision: 6 }),
    "0.000000",
  );
});

test("the norm stays finite for a large finite difference", () => {
  assert.equal(matrixDisplacement([[0, 0]], [[3, 4]]), 5);
  assert.equal(matrixDisplacement([[1e308]], [[0]]), 1e308);
  assert.equal(coreDrift([[0]], [[1e308]], 1), 1e308);
  const scaled = matrixDisplacement(
    [[0, 0]],
    [[3e307, 4e307]],
  );
  assert.ok(Number.isFinite(scaled));
  assert.ok(Math.abs(scaled / 5e307 - 1) < 1e-12);
  // A true norm past the largest double still reads Infinity.
  assert.equal(matrixDisplacement([[1e308]], [[-1e308]]), Infinity);
});
