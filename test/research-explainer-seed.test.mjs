import assert from "node:assert/strict";
import test from "node:test";
import { makeToyCell, seededRandom, stepToyCell } from "../src/research-explainer.js";

test("seededRandom rejects seeds that used to collide onto one stream", () => {
  for (const seed of [1.9, "1", true, 4294967297, -1, null, undefined, Number.NaN, Number.POSITIVE_INFINITY, "abc", [], {}]) {
    assert.throws(() => seededRandom(seed), /seed must be an integer between 0 and 4294967295/);
  }
  assert.equal(seededRandom(1)(), 0.23645552527159452);
  assert.equal(seededRandom(4294967295)(), seededRandom(4294967295)());
  // Seed 0 keeps the fallback constant.
  assert.equal(seededRandom(0)(), 0.26099918875843287);
  assert.equal(seededRandom(0)(), seededRandom(0x9e3779b9)());
});

test("makeToyCell checks the seed, the options, and the size cap", () => {
  assert.throws(() => makeToyCell("7"), /seed must be an integer/);
  assert.throws(() => makeToyCell(7.9), /seed must be an integer/);
  assert.throws(() => makeToyCell(Number.NaN), /seed must be an integer/);
  assert.equal(makeToyCell(7).seed, 7);
  assert.equal(makeToyCell().seed, 20261112);
  assert.equal(makeToyCell(7, null).size, 8);
  assert.throws(() => makeToyCell(7, { sizee: 12 }), /unknown option sizee; known options are size, coreRows/);
  // The seed is checked before the options, so its error wins when both are wrong.
  assert.throws(() => makeToyCell("7", { sizee: 12 }), /seed must be an integer/);
  assert.throws(() => makeToyCell(7, []), /options must be a plain object/);
  assert.throws(() => makeToyCell(7, { size: 1025 }), /size must be an integer between 4 and 1024/);
  assert.throws(() => makeToyCell(7, { size: 100000 }), /size must be an integer between 4 and 1024/);
  assert.equal(makeToyCell(7, { size: 4, coreRows: 1 }).matrix.length, 4);
});

test("stepToyCell checks its options by name", () => {
  const cell = makeToyCell(7);
  assert.throws(() => stepToyCell(cell, { radiuss: 0.01 }), /unknown option radiuss; known options are radius, novelty/);
  assert.throws(() => stepToyCell(cell, { radius: "0.1" }), /radius must be a finite number/);
  assert.throws(() => stepToyCell(cell, { radius: true }), /radius must be a finite number/);
  assert.throws(() => stepToyCell(cell, { radius: Number.NaN }), /radius must be a finite number/);
  assert.throws(() => stepToyCell(cell, { novelty: "1" }), /novelty must be a finite number/);
  assert.throws(() => stepToyCell(cell, { novelty: Number.POSITIVE_INFINITY }), /novelty must be a finite number/);
  assert.equal(stepToyCell(cell, null).accepted, 1);
  assert.equal(stepToyCell(cell, { radius: null, novelty: undefined }).accepted, 1);
});

test("finite out-of-range radius and novelty still clamp", () => {
  const cell = makeToyCell(7);
  assert.deepEqual(stepToyCell(cell, { radius: 100 }), stepToyCell(cell, { radius: 3 }));
  assert.deepEqual(stepToyCell(cell, { novelty: 5 }), stepToyCell(cell, { novelty: 1 }));
  assert.deepEqual(stepToyCell(cell, { novelty: -1 }), stepToyCell(cell, { novelty: 0 }));
});
