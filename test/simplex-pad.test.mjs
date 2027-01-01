import assert from "node:assert/strict";
import test from "node:test";
import { barycentric, mountSimplexPad, pointFromWeights, projectToSimplex, weightsAt } from "../src/simplex-pad.js";

const A = [110, 18];
const B = [16, 186];
const C = [204, 186];
const close = (a, b, eps = 1e-9) => a.every((x, i) => Math.abs(x - b[i]) < eps);

test("vertices have unit barycentric coordinates", () => {
  assert.ok(close(barycentric(A, A, B, C), [1, 0, 0]));
  assert.ok(close(barycentric(B, A, B, C), [0, 1, 0]));
  assert.ok(close(barycentric(C, A, B, C), [0, 0, 1]));
});

test("the centroid is the equal blend", () => {
  const g = [(A[0] + B[0] + C[0]) / 3, (A[1] + B[1] + C[1]) / 3];
  assert.ok(close(barycentric(g, A, B, C), [1 / 3, 1 / 3, 1 / 3]));
});

test("weights -> point -> weights round-trips anywhere on the simplex", () => {
  for (const w of [[0.2, 0.3, 0.5], [0.5, 0, 0.5], [0.35, 0.35, 0.3], [0, 1, 0]]) {
    assert.ok(close(barycentric(pointFromWeights(w, A, B, C), A, B, C), w));
  }
});

test("points outside the triangle snap to a valid blend (non-negative, sums to 1)", () => {
  for (const p of [[0, 0], [300, 300], [110, 400], [-50, 120]]) {
    const w = weightsAt(p, A, B, C);
    assert.ok(w.every((x) => x >= 0));
    assert.ok(Math.abs(w.reduce((s, x) => s + x, 0) - 1) < 1e-12);
  }
});

test("projectToSimplex normalises and falls back to the first preset for all-zero input", () => {
  assert.deepEqual(projectToSimplex([2, 2, 0]), [0.5, 0.5, 0]);
  assert.deepEqual(projectToSimplex([0, 0, 0]), [1, 0, 0]);
  assert.deepEqual(projectToSimplex([-1, 1, 0]), [0, 1, 0]);
});

test("projectToSimplex keeps large finite weights summing to 1", () => {
  assert.deepEqual(projectToSimplex([1e308, 1e308, 0]), [0.5, 0.5, 0]);
  assert.deepEqual(projectToSimplex([5e-324, 5e-324, 0]), [0.5, 0.5, 0]);
  assert.deepEqual(projectToSimplex([1e-13, 0, 0]), [1, 0, 0]);
});

test("projectToSimplex refuses non-finite and non-number weights", () => {
  for (const w of [[Infinity, 1, 0], [NaN, 1, 0], ["0.5", true, null], [], "abc", null]) {
    assert.throws(() => projectToSimplex(w), TypeError);
  }
});

test("pointFromWeights refuses a fourth weight and bad points", () => {
  assert.throws(() => pointFromWeights([1, 1, 1, 97], A, B, C), RangeError);
  assert.throws(() => pointFromWeights([Infinity, 0, 0], A, B, C), TypeError);
  assert.throws(() => pointFromWeights([1, 0, 0], ["110", 18], B, C), TypeError);
});

test("barycentric refuses non-finite and non-number points", () => {
  assert.throws(() => barycentric([NaN, 0], A, B, C), TypeError);
  assert.throws(() => barycentric(["110", "18"], A, B, C), TypeError);
  assert.throws(() => barycentric([110], A, B, C), TypeError);
  assert.throws(() => barycentric([110, 18, 0], A, B, C), TypeError);
});

test("barycentric does not depend on the size of the triangle", () => {
  assert.ok(close(barycentric([0, 0], [0, 0], [1e-7, 0], [0, 1e-7]), [1, 0, 0]));
  assert.ok(close(barycentric([0, 0], [0, 0], [1e308, 0], [0, 1e308]), [1, 0, 0]));
  assert.throws(() => barycentric([0, 0], [0, 0], [1, 1], [2, 2]), /degenerate triangle/);
});

test("weightsAt refuses a non-finite pointer instead of snapping to a vertex", () => {
  assert.throws(() => weightsAt([NaN, NaN], A, B, C), TypeError);
  assert.throws(() => weightsAt([Infinity, 0], A, B, C), TypeError);
});

test("mountSimplexPad refuses bad options before touching the document", () => {
  const host = { appendChild() {} };
  assert.throws(() => mountSimplexPad(null, { labels: ["a", "b", "c"] }), TypeError);
  assert.throws(() => mountSimplexPad(host, { labels: ["a", "b"] }), TypeError);
  assert.throws(() => mountSimplexPad(host, { labels: ["a", "b", 3] }), TypeError);
  assert.throws(() => mountSimplexPad(host, { labels: ["a", "b", "c"], weights: [1, 0] }), RangeError);
  assert.throws(() => mountSimplexPad(host, { labels: ["a", "b", "c"], hues: [NaN] }), TypeError);
  assert.throws(() => mountSimplexPad(host, { labels: ["a", "b", "c"], onChange: "x" }), TypeError);
});

test("the pad does not redraw or emit when the weights do not change", async () => {
  const { mountSimplexPad } = await import("../src/simplex-pad.js");
  class El {
    constructor() { this.attrs = {}; this.style = {}; this.kids = []; this.handlers = {}; this.ariaWrites = 0; }
    setAttribute(k, v) { this.attrs[k] = v; if (k === "aria-valuetext") this.ariaWrites += 1; }
    appendChild(c) { this.kids.push(c); return c; }
    addEventListener(t, f) { this.handlers[t] = f; }
    setPointerCapture() {}
    getBoundingClientRect() { return { left: 0, top: 0, width: 220, height: 220 }; }
  }
  let svg = null;
  const realDocument = globalThis.document;
  globalThis.document = { createElementNS: () => { const e = new El(); if (!svg) svg = e; return e; } };
  try {
    let calls = 0;
    const pad = mountSimplexPad(new El(), { labels: ["a", "b", "c"], weights: [1, 0, 0], onChange: () => { calls += 1; } });
    assert.equal(svg.ariaWrites, 1, "mount draws once");
    pad.set([1, 0, 0]);
    pad.set([2, 0, 0]);
    pad.set([1, 0, 0]);
    assert.equal(calls, 0, "setting the current blend emits nothing");
    assert.equal(svg.ariaWrites, 1, "setting the current blend draws nothing");
    pad.set([0, 1, 0]);
    pad.set([0, 1, 0]);
    assert.equal(calls, 1, "a new blend emits once, its repeat does not");
    svg.handlers.pointerdown({ clientX: 110, clientY: 18, pointerId: 1 });
    assert.equal(calls, 2, "pressing the top vertex moves the blend");
    svg.handlers.pointermove({ clientX: 110, clientY: -50 });
    svg.handlers.pointermove({ clientX: 90, clientY: -80 });
    assert.equal(calls, 2, "dragging outside the vertex stays on the same blend");
    assert.deepEqual(pad.get(), [1, 0, 0]);
    svg.handlers.keydown({ key: "ArrowUp", preventDefault() {} });
    assert.equal(calls, 2, "an arrow key into the boundary emits nothing");
  } finally {
    if (realDocument === undefined) delete globalThis.document;
    else globalThis.document = realDocument;
  }
});
