import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import {
  clamp,
  coreDrift,
  formatMetric,
  makeToyCell,
  mountResearchExplainer,
  matrixDisplacement,
  rangeProgress,
  seededRandom,
  stepToyCell,
  toyCellMetrics,
} from "../src/research-explainer.js";

test("clamp bounds numbers and rejects bad ranges", () => {
  assert.equal(clamp(2, 0, 1), 1);
  assert.equal(clamp(-2, 0, 1), 0);
  assert.equal(clamp(0.4, 0, 1), 0.4);
  assert.throws(() => clamp(2, 1, 0), /min/);
  assert.throws(() => clamp(Number.NaN, 0, 1), /finite/);
});

test("seededRandom is deterministic and stays in range", () => {
  const a = seededRandom(20261112);
  const b = seededRandom(20261112);
  const valuesA = [a(), a(), a()];
  const valuesB = [b(), b(), b()];
  assert.deepEqual(valuesA, valuesB);
  for (const value of valuesA) assert.ok(value >= 0 && value < 1);
});

test("rangeProgress reports clamped percentages", () => {
  assert.equal(rangeProgress(5, 0, 10), 50);
  assert.equal(rangeProgress(-1, 0, 10), 0);
  assert.equal(rangeProgress(11, 0, 10), 100);
  assert.throws(() => rangeProgress(1, 10, 0), /min/);
});

test("formatMetric keeps fixed precision and optional sign", () => {
  assert.equal(formatMetric(0.123456, { precision: 2 }), "0.12");
  assert.equal(formatMetric(2, { signed: true }), "+2.000");
  assert.equal(formatMetric(-2, { signed: true }), "-2.000");
  assert.equal(formatMetric(Number.NaN), "n/a");
});

test("toy cells are deterministic, sized and keep the core when stepped", () => {
  const a = makeToyCell(20261112);
  const b = makeToyCell(20261112);
  assert.deepEqual(a.matrix, b.matrix);
  assert.equal(a.matrix.length, 8);
  assert.equal(a.matrix.every((row) => row.length === 8), true);

  const stepped = stepToyCell(a, { radius: 2, novelty: 0.75 });
  assert.equal(stepped.accepted, 1);
  assert.equal(coreDrift(a.matrix, stepped.matrix, a.coreRows), 0);
  assert.ok(matrixDisplacement(a.matrix, stepped.matrix) > 0);
  assert.equal(toyCellMetrics(stepped).frozenCore, true);
});

test("a tiny radius rejects the candidate without changing the matrix", () => {
  const cell = makeToyCell(20261112);
  const stepped = stepToyCell(cell, { radius: 0.05, novelty: 1 });
  assert.equal(stepped.rejected, 1);
  assert.equal(stepped.accepted, 0);
  assert.deepEqual(stepped.matrix, cell.matrix);
  assert.ok(stepped.displacement > 0);
});

test("the tick loop keeps one pending frame and follows reduced motion changes", () => {
  const src = readFileSync(new URL("../src/research-explainer.js", import.meta.url), "utf8");
  // No list of scheduled ids grows for the life of the page.
  assert.doesNotMatch(src, /frames\.push/);
  assert.match(src, /let frame = 0;/);
  // Starting refuses to schedule twice, and a tick that runs under reduced
  // motion schedules nothing after it.
  assert.match(src, /if \(disposed \|\| frame \|\| reduced\?\.matches \|\| !config\.tick\) return;/);
  assert.match(src, /if \(!disposed && !reduced\?\.matches\) frame = window\.requestAnimationFrame\(tick\);/);
  // Stop cancels the one pending frame.
  assert.match(src, /const stop = \(\) => \{\s+if \(frame\) window\.cancelAnimationFrame\(frame\);\s+frame = 0;\s+\};/);
  // A reduced motion change stops or restarts the loop, and destroy removes
  // the listener and stops the loop.
  assert.match(src, /if \(reduced\?\.matches\) stop\(\);\s+else start\(\);/);
  assert.match(src, /reduced\?\.addEventListener\?\.\("change", onReducedChange\);/);
  assert.match(src, /disposers\.push\(\(\) => reduced\?\.removeEventListener\?\.\("change", onReducedChange\)\);/);
  assert.match(src, /destroy\(\) \{\s+if \(disposed\) return;\s+disposed = true;\s+stop\(\);/);
});

// Mount with a fake frame queue and motion setting, so the loop lifecycle
// runs without a browser. flush() runs the one pending frame, if any.
function mountWithFakeFrames(config, { reducedMotion = false } = {}) {
  let nextId = 1;
  const pending = new Map();
  const reduced = {
    matches: reducedMotion,
    listeners: new Set(),
    addEventListener: (type, fn) => reduced.listeners.add(fn),
    removeEventListener: (type, fn) => reduced.listeners.delete(fn),
  };
  const previousWindow = globalThis.window;
  globalThis.window = {
    devicePixelRatio: 1,
    matchMedia: () => reduced,
    requestAnimationFrame: (cb) => {
      const id = nextId;
      nextId += 1;
      pending.set(id, cb);
      return id;
    },
    cancelAnimationFrame: (id) => pending.delete(id),
    addEventListener: () => {},
    removeEventListener: () => {},
  };
  const canvas = {
    clientWidth: 100,
    clientHeight: 50,
    width: 0,
    height: 0,
    getContext: () => ({ setTransform: () => {}, clearRect: () => {} }),
  };
  const root = {
    querySelector: (selector) => (selector === "[data-stage]" ? canvas : null),
    querySelectorAll: () => [],
  };
  try {
    const handle = mountResearchExplainer(root, config);
    return {
      handle,
      pending,
      setReducedMotion(matches) {
        reduced.matches = matches;
        for (const fn of [...reduced.listeners]) fn();
      },
      flush() {
        const entry = [...pending.entries()][0];
        if (!entry) return false;
        pending.delete(entry[0]);
        entry[1]();
        return true;
      },
      restore() {
        if (previousWindow === undefined) delete globalThis.window;
        else globalThis.window = previousWindow;
      },
    };
  } catch (error) {
    if (previousWindow === undefined) delete globalThis.window;
    else globalThis.window = previousWindow;
    throw error;
  }
}

test("a tick that destroys its handle queues nothing and renders nothing after", () => {
  let renders = 0;
  let mounted;
  mounted = mountWithFakeFrames({
    initialState: 0,
    render: () => { renders += 1; },
    tick: (state) => {
      mounted.handle.destroy();
      return state + 1;
    },
  });
  try {
    assert.equal(mounted.pending.size, 1);
    assert.equal(renders, 1);
    assert.equal(mounted.flush(), true);
    assert.equal(mounted.pending.size, 0);
    assert.equal(renders, 1);
    assert.equal(mounted.flush(), false);
    assert.equal(renders, 1);
  } finally {
    mounted.restore();
  }
});

test("destroy cancels the pending frame, and reduced motion stops and restarts it", () => {
  let ticks = 0;
  const mounted = mountWithFakeFrames({
    initialState: 0,
    render: () => {},
    tick: (state) => { ticks += 1; return state + 1; },
  });
  try {
    assert.equal(mounted.pending.size, 1);
    mounted.setReducedMotion(true);
    assert.equal(mounted.pending.size, 0);
    assert.equal(mounted.flush(), false);
    mounted.setReducedMotion(false);
    assert.equal(mounted.pending.size, 1);
    assert.equal(mounted.flush(), true);
    assert.equal(ticks, 1);
    assert.equal(mounted.pending.size, 1);
    mounted.handle.destroy();
    assert.equal(mounted.pending.size, 0);
    mounted.handle.destroy();
    assert.equal(mounted.pending.size, 0);
  } finally {
    mounted.restore();
  }
});

test("a render that destroys its handle queues nothing after", () => {
  let renders = 0;
  let destroyOnRender = false;
  let mounted;
  mounted = mountWithFakeFrames({
    initialState: 0,
    render: () => {
      renders += 1;
      if (destroyOnRender) mounted.handle.destroy();
    },
    tick: (state) => state + 1,
  });
  try {
    assert.equal(mounted.pending.size, 1);
    assert.equal(renders, 1);
    destroyOnRender = true;
    assert.equal(mounted.flush(), true);
    assert.equal(renders, 2);
    assert.equal(mounted.pending.size, 0);
    assert.equal(mounted.flush(), false);
    assert.equal(renders, 2);
  } finally {
    mounted.restore();
  }
});
