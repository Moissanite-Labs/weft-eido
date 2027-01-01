// The landing map: settling, the interference field, and its contours.
import { test } from "node:test";
import assert from "node:assert/strict";
import { settle, sources, fieldAt, prepareGrid, sampleGrid, isolines, contours, nearestSource, beatPeriod, sourceRadius, FAMILIES, REACH, FIELD } from "../site/assets/field-math.js";

const PLACES = [
  ["style", 9, "modules", "main"], ["reading", 9, "modules", "main"], ["field", 7, "rebuild", "blocked"], ["explainer", 6, "research", "main"],
  ["archive", 5, "modules", "main"], ["simulations", 6, "research", "main"], ["identifiability", 5, "research", "main"], ["harmonic", 6, "research", "main"],
].map(([id, weight, family, state]) => ({ id, weight, family, state }));

for (const [width, height] of [[1180, 740], [360, 580], [900, 900]]) {
  test(`sources settle apart and inside a ${width} × ${height} map, the same way every time`, () => {
    const a = settle(PLACES, { width, height }), b = settle(PLACES, { width, height });
    assert.deepEqual(a.pos, b.pos, "deterministic");
    for (let i = 0; i < PLACES.length; i += 1) {
      assert.ok(a.pos[i].x >= 0 && a.pos[i].x <= width && a.pos[i].y >= 0 && a.pos[i].y <= height);
      for (let j = i + 1; j < PLACES.length; j += 1) {
        const d = Math.hypot(a.pos[i].x - a.pos[j].x, a.pos[i].y - a.pos[j].y);
        assert.ok(d >= (a.r[i] + a.r[j]) * 0.95, `${PLACES[i].id} and ${PLACES[j].id} overlap`);
      }
    }
  });
}

test("amplitude follows weight, frequency follows family, reach follows state", () => {
  const { pos } = settle(PLACES, { width: 1000, height: 700 });
  const src = sources(PLACES, pos, { width: 1000, height: 700 });
  assert.equal(src[0].amp, 1);
  assert.ok(src[4].amp < src[0].amp);
  assert.equal(src[0].f, src[1].f, "one family, one frequency");
  assert.ok(Math.abs(src[3].f / src[0].f - FAMILIES.research.ratio) < 1e-12);
  assert.ok(src[2].reach < src[0].reach, "blocked work reaches less far");
  assert.ok(Math.abs(src[0].reach / src[2].reach - REACH.main / REACH.blocked) < 1e-12);
  const speed = (s) => s.lambda * s.f;
  assert.ok(Math.abs(speed(src[0]) - speed(src[3])) < 1e-9, "one wave speed for every family");
});

test("the fringes between two sources of one family stand still", () => {
  const two = [{ id: "a", weight: 1, family: "modules", state: "main" }, { id: "b", weight: 1, family: "modules", state: "main" }];
  const src = sources(two, [{ x: 300, y: 300 }, { x: 500, y: 300 }], { width: 800, height: 600 });
  // On the perpendicular bisector both waves arrive in phase at every moment.
  for (const t of [0, 0.37, 1.9]) {
    const mid = fieldAt(400, 420, t, src);
    const alone = fieldAt(400, 420, t, [src[0]]);
    assert.ok(Math.abs(mid - 2 * alone) < 1e-9);
  }
  // Anywhere, a one-family field is R(x)·cos(ωt − θ(x)): its envelope over a
  // period is the same now and later. Two families beat, so theirs changes.
  const envelope = (srcs, x, y, t0, period) => {
    let m = 0;
    for (let k = 0; k < 400; k += 1) m = Math.max(m, Math.abs(fieldAt(x, y, t0 + (k / 400) * period, srcs)));
    return m;
  };
  const T = 1 / src[0].f;
  assert.ok(Math.abs(envelope(src, 437, 352, 0, T) - envelope(src, 437, 352, 4.3, T)) < 1e-3);
  const mixed = sources([two[0], { ...two[1], family: "research" }], [{ x: 300, y: 300 }, { x: 500, y: 300 }], { width: 800, height: 600 });
  const half = beatPeriod("modules", "research") / 2;
  assert.ok(Math.abs(envelope(mixed, 437, 352, 0, T) - envelope(mixed, 437, 352, half, T)) > 0.05, "different families drift");
  assert.equal(beatPeriod("modules", "modules"), Infinity);
  assert.ok(Number.isFinite(beatPeriod("modules", "research")));
});

test("the grid sampler agrees with the point formula, and silences sources not yet arrived", () => {
  const { pos } = settle(PLACES, { width: 400, height: 300 });
  const src = sources(PLACES, pos, { width: 400, height: 300 });
  const cell = 10, cols = 40, rows = 30;
  const grid = prepareGrid(src, cols, rows, cell, { d0: 30 });
  const out = sampleGrid(grid, src, 1.234, new Float32Array(cols * rows));
  const q = 17 * cols + 23;
  assert.ok(Math.abs(out[q] - fieldAt(23.5 * cell, 17.5 * cell, 1.234, src, { d0: 30 })) < 1e-4);
  const quiet = sampleGrid(grid, src, 1.234, new Float32Array(cols * rows), { arrive: () => 0 });
  assert.ok(quiet.every((v) => v === 0));
});

test("isolines trace a sign change and nothing else", () => {
  const cols = 4, rows = 3;
  const v = Float32Array.from({ length: cols * rows }, (_, k) => (k % cols) - 1.5);
  const seg = isolines(v, cols, rows, 0);
  assert.equal(seg.length, 4 * (rows - 1), "one vertical segment per row of cells");
  for (let q = 0; q < seg.length; q += 4) { assert.ok(Math.abs(seg[q] - 2) < 1e-6); assert.ok(Math.abs(seg[q + 2] - 2) < 1e-6); }
  assert.equal(isolines(new Float32Array(12).fill(1), cols, rows, 0).length, 0);
  const still = Float32Array.from({ length: cols * rows }, (_, k) => ((k % cols) - 1.5) * 0.001);
  assert.ok(isolines(still, cols, rows, 0).length > 0, "noise crosses zero");
  assert.equal(isolines(still, cols, rows, 0, 0.05).length, 0, "but still water draws no node");
});

test("a press lands on the nearest source within reach", () => {
  const pos = [{ x: 10, y: 10 }, { x: 100, y: 10 }];
  assert.equal(nearestSource(pos, [20, 20], 14, 12), 0);
  assert.equal(nearestSource(pos, [20, 20], 96, 8), 1);
  assert.equal(nearestSource(pos, [20, 20], 55, 60), -1);
});

test("every shortcut in the sampler gives the point formula: boost, jitter, arrived fronts, a reused grid", () => {
  const opts = { width: 400, height: 300 }, cell = 10, cols = 40, rows = 30, d0 = 30, t = 2.345;
  const { pos } = settle(PLACES, opts);
  const src = sources(PLACES, pos, opts);
  const grid = prepareGrid(src, cols, rows, cell, { d0 });
  const near = (out, srcs, more = {}) => {
    for (const [i, j] of [[0, 0], [23, 17], [39, 29], [8, 21]]) {
      assert.ok(Math.abs(out[j * cols + i] - fieldAt((i + 0.5) * cell, (j + 0.5) * cell, t, srcs, { d0, ...more })) < 1e-4);
    }
  };
  const buf = () => new Float32Array(cols * rows);
  near(sampleGrid(grid, src, t, buf()), src);
  near(sampleGrid(grid, src, t, buf(), { boost: 3 }), src, { boost: 3 });
  near(sampleGrid(grid, src, t, buf(), { arrive: () => 1e4 }), src);
  const jitter = (s) => 0.3 * s;
  near(sampleGrid(grid, src, t, buf(), { jitter }), src.map((q, s) => ({ ...q, phase: q.phase + jitter(s) })));
  const moved = src.map((q) => ({ ...q, x: q.x + 13, y: q.y - 7 }));
  const again = prepareGrid(moved, cols, rows, cell, { d0, reuse: grid });
  assert.equal(again.re[0], grid.re[0], "refilled in place");
  near(sampleGrid(again, moved, t, buf()), moved);
});

test("contours are the isolines, joined: the same segments in far fewer lines", () => {
  const cols = 60, rows = 40;
  const v = Float32Array.from({ length: cols * rows }, (_, q) => Math.sin((q % cols) * 0.31) * Math.cos(Math.floor(q / cols) * 0.27) + 0.3 * Math.sin(q % cols * 0.11 + Math.floor(q / cols) * 0.4));
  const key = (a, b, c, d) => { const p = `${a.toFixed(4)},${b.toFixed(4)}`, q = `${c.toFixed(4)},${d.toFixed(4)}`; return p < q ? `${p} ${q}` : `${q} ${p}`; };
  for (const [level, alive] of [[0, 0], [0.3, 0], [0, 0.2]]) {
    const seg = isolines(v, cols, rows, level, alive), want = [], got = [];
    for (let q = 0; q < seg.length; q += 4) want.push(key(seg[q], seg[q + 1], seg[q + 2], seg[q + 3]));
    const lines = contours(v, cols, rows, level, alive);
    for (const l of lines) for (let q = 2; q < l.length; q += 2) got.push(key(l[q - 2], l[q - 1], l[q], l[q + 1]));
    assert.ok(want.length > 50);
    assert.deepEqual(got.sort(), want.sort());
    // Skipping still water cuts lines where the field goes quiet, so there they are shorter.
    assert.ok(lines.length < want.length / (alive ? 2 : 5), `${lines.length} lines for ${want.length} segments`);
  }
  const bump = Float32Array.from({ length: 49 }, (_, q) => 2 - Math.hypot((q % 7) - 3, Math.floor(q / 7) - 3));
  const [ring, ...rest] = contours(bump, 7, 7, 0);
  assert.equal(rest.length, 0);
  assert.deepEqual(ring.slice(0, 2), ring.slice(-2), "a closed contour ends where it began");
});

test("bad numbers are refused instead of returning NaN positions and fields", () => {
  const two = [{ id: "a", weight: 1, family: "modules", state: "main" }, { id: "b", weight: 4, family: "research", state: "open" }];
  const pos = [{ x: 100, y: 100 }, { x: 300, y: 100 }];
  const src = sources(two, pos, { width: 800, height: 600 });
  const grid = prepareGrid(src, 4, 3, 10);

  // Zero weight is allowed. It takes the base radius and amplitude 0, and an
  // all-zero set settles to finite positions.
  const zero = settle([{ ...two[0], weight: 0 }, { ...two[1], weight: 0 }], { width: 800, height: 600, steps: 4 });
  assert.ok(zero.pos.every((q) => Number.isFinite(q.x) && Number.isFinite(q.y)));
  assert.ok(zero.r.every((radius) => radius === 600 * 0.07));
  assert.equal(sources([{ ...two[0], weight: 0 }], [pos[0]], { width: 800, height: 600 })[0].amp, 0);
  assert.equal(sourceRadius(0, 0, 800, 600), 600 * 0.07);

  assert.throws(() => sourceRadius(NaN, 4, 800, 600), TypeError);
  assert.throws(() => sourceRadius("4", 4, 800, 600), TypeError);
  assert.throws(() => sourceRadius(-1, 4, 800, 600), RangeError);
  assert.throws(() => sourceRadius(1, 0, 800, 600), RangeError);
  assert.throws(() => settle([{ ...two[0], weight: "9" }], { width: 800, height: 600 }), TypeError);
  assert.throws(() => settle([{ ...two[0], weight: -1 }], { width: 800, height: 600 }), RangeError);
  assert.throws(() => settle(two, { width: -800, height: 600 }), RangeError);
  assert.throws(() => settle(two, { width: NaN, height: 600 }), TypeError);
  assert.throws(() => settle(two, { width: 800, height: 600, steps: -5 }), RangeError);
  assert.throws(() => settle(two, { width: 800, height: 600, steps: 2.5 }), RangeError);
  assert.throws(() => settle(two, { width: 800, height: 600, record: -1 }), RangeError);
  assert.throws(() => settle(two, { width: 800, height: 600, from: [pos[0]] }), RangeError);
  assert.throws(() => settle(two, { width: 800, height: 600, from: [{ x: NaN, y: 0 }, pos[1]] }), TypeError);
  assert.throws(() => settle(null, { width: 800, height: 600 }), TypeError);
  assert.throws(() => sources(two, pos, { width: 800, height: 600, density: NaN }), TypeError);
  assert.throws(() => sources(two, pos, { width: 800, height: 600, density: "0.9" }), TypeError);
  assert.throws(() => sources(two, [pos[0]], { width: 800, height: 600 }), RangeError);

  // Inherited names take the stated fallback. They do not slip past it.
  const odd = sources([{ id: "x", weight: 1, family: "toString", state: "toString" }], [pos[0]], { width: 800, height: 600 })[0];
  assert.equal(odd.f, FIELD.F0 * FAMILIES.research.ratio);
  assert.ok(Number.isFinite(odd.lambda) && Number.isFinite(odd.reach));

  assert.throws(() => fieldAt(100, 100, 0, src, { d0: 0 }), RangeError);
  assert.throws(() => fieldAt(100, 100, 0, src, { d0: -40 }), RangeError);
  assert.throws(() => fieldAt(100, 100, 0, src, { boost: "0" }), TypeError);
  assert.throws(() => fieldAt(NaN, 100, 0, src), TypeError);
  assert.throws(() => prepareGrid(src, 2.5, 3, 10), RangeError);
  assert.throws(() => prepareGrid(src, -2, 3, 10), RangeError);
  assert.throws(() => prepareGrid(src, 4, 3, NaN), TypeError);
  assert.throws(() => sampleGrid(grid, src, 0, new Float32Array(2)), RangeError);
  assert.throws(() => sampleGrid(grid, src, NaN, new Float32Array(12)), TypeError);
  assert.throws(() => sampleGrid(grid, src, 0, new Float32Array(12), { arrive: () => NaN }), TypeError);
  assert.throws(() => sampleGrid(grid, src, 0, new Float32Array(12), { jitter: () => NaN }), TypeError);
  assert.throws(() => isolines(Float32Array.from([NaN, -1, 1, -1]), 2, 2, 0), TypeError);
  assert.throws(() => isolines(new Float32Array(2), 4, 3, 0), RangeError);
  assert.throws(() => isolines(new Float32Array(12), 4, 3, NaN), TypeError);
  assert.throws(() => isolines(new Float32Array(12), 4, 3, 0, -1), RangeError);
  assert.throws(() => nearestSource(pos, [20], 100, 100), RangeError);
  assert.throws(() => nearestSource(pos, [20, -20], 100, 100), RangeError);
  assert.equal(nearestSource(pos, [20, 20], NaN, 100), -1);
  assert.throws(() => beatPeriod("bogus", "modules"), RangeError);
  assert.throws(() => beatPeriod("toString", "modules"), RangeError);
  assert.throws(() => beatPeriod(null, "modules"), TypeError);
});
