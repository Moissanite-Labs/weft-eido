import assert from "node:assert/strict";
import test from "node:test";

import { makeToyCell, stepToyCell, toyCellMetrics } from "../src/research-explainer.js";

test("a cell from makeToyCell steps and reads as before", () => {
  const cell = makeToyCell(7);
  const stepped = stepToyCell(cell);
  assert.equal(stepped.accepted, 1);
  assert.equal(stepped.rejected, 0);
  assert.ok(Number.isFinite(stepped.displacement));
  assert.deepEqual(stepped.matrix[0], cell.matrix[0]);
  assert.deepEqual(stepped.matrix[1], cell.matrix[1]);
  assert.deepEqual(toyCellMetrics(stepped), {
    displacement: stepped.displacement,
    coreRows: 2,
    accepted: 1,
    rejected: 0,
    frozenCore: true,
  });
  const withExtra = stepToyCell({ ...cell, note: "kept" });
  assert.equal(withExtra.note, "kept");
});

test("bad cell fields fail by name in stepToyCell", () => {
  const cell = makeToyCell(7);
  assert.throws(() => stepToyCell(null), /cell must be an object/);
  assert.throws(() => stepToyCell({}), /cell\.seed/);
  for (const seed of ["7", NaN, null, -1, 4294967296, 1.5]) {
    assert.throws(() => stepToyCell({ ...cell, seed }), /cell\.seed/);
  }
  for (const size of ["8", 3, 8.5, NaN]) {
    assert.throws(() => stepToyCell({ ...cell, size }), /cell\.size/);
  }
  for (const coreRows of [0, -2, 1.5, 8, 99, "2"]) {
    assert.throws(() => stepToyCell({ ...cell, coreRows }), /cell\.coreRows/);
  }
  for (const accepted of ["3", NaN, -1, 1.5]) {
    assert.throws(() => stepToyCell({ ...cell, accepted }), /cell\.accepted/);
  }
  for (const rejected of [null, -1, 0.5]) {
    assert.throws(() => stepToyCell({ ...cell, rejected }), /cell\.rejected/);
  }
  for (const displacement of ["0.1", NaN, Infinity, -1]) {
    assert.throws(() => stepToyCell({ ...cell, displacement }), /cell\.displacement/);
  }
});

test("a matrix that does not match size fails by position", () => {
  const cell = makeToyCell(7);
  assert.throws(() => stepToyCell({ ...cell, matrix: cell.matrix.slice(0, 4) }), /cell\.matrix must/);
  assert.throws(() => stepToyCell({ ...cell, size: 4 }), /cell\.matrix must/);
  const ragged = cell.matrix.map((row) => [...row]);
  ragged[7] = ragged[7].slice(0, 3);
  assert.throws(() => stepToyCell({ ...cell, matrix: ragged }), /cell\.matrix\[7\] must/);
  const nanEntry = cell.matrix.map((row) => [...row]);
  nanEntry[7][7] = NaN;
  assert.throws(() => stepToyCell({ ...cell, matrix: nanEntry }), /cell\.matrix\[7\]\[7\]/);
  const stringEntry = cell.matrix.map((row) => [...row]);
  stringEntry[0][0] = "0.5";
  assert.throws(() => stepToyCell({ ...cell, matrix: stringEntry }), /cell\.matrix\[0\]\[0\]/);
});

test("toyCellMetrics checks the same shape", () => {
  const cell = makeToyCell(7);
  assert.throws(() => toyCellMetrics(null), /cell must be an object/);
  assert.throws(() => toyCellMetrics({}), /cell\.seed/);
  assert.throws(() => toyCellMetrics({ ...cell, accepted: "3" }), /cell\.accepted/);
  assert.throws(() => toyCellMetrics({ ...cell, displacement: NaN }), /cell\.displacement/);
  assert.throws(() => toyCellMetrics({ ...cell, coreRows: 99 }), /cell\.coreRows/);
  assert.equal(toyCellMetrics(cell).frozenCore, true);
});
