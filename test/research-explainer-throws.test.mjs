import assert from "node:assert/strict";
import test from "node:test";
import { mountResearchExplainer } from "../src/research-explainer.js";

// Element stand-ins, so a test can make each host function throw in turn and
// read back what the canvas, the readouts, and the frame queue did.
function harness() {
  const previousWindow = globalThis.window;
  const previousObserver = globalThis.ResizeObserver;
  const frames = [];
  globalThis.window = {
    devicePixelRatio: 1,
    matchMedia: () => ({ matches: false }),
    addEventListener: () => {},
    removeEventListener: () => {},
    requestAnimationFrame: (callback) => {
      frames.push(callback);
      return frames.length;
    },
    cancelAnimationFrame: () => {},
  };
  globalThis.ResizeObserver = class {
    observe() {}
    disconnect() {}
  };
  const canvas = {
    clientWidth: 100,
    clientHeight: 50,
    width: 0,
    height: 0,
    clears: 0,
    draws: 0,
  };
  canvas.ctx = {
    setTransform() {},
    clearRect() {
      canvas.clears += 1;
    },
  };
  canvas.getContext = () => canvas.ctx;
  const button = {
    dataset: { action: "step" },
    handlers: {},
    addEventListener(type, handler) {
      button.handlers[type] = handler;
    },
    removeEventListener() {},
  };
  const kpis = { n: { textContent: "start" }, m: { textContent: "start" } };
  const root = {
    querySelector: (selector) => {
      if (selector === "[data-stage]") return canvas;
      const match = selector.match(/^\[data-kpi="([^"]+)"\]$/);
      return match ? (kpis[match[1]] ?? null) : null;
    },
    querySelectorAll: (selector) => (selector === "[data-action]" ? [button] : []),
  };
  const restore = () => {
    globalThis.window = previousWindow;
    globalThis.ResizeObserver = previousObserver;
  };
  return { root, canvas, button, kpis, frames, restore };
}

test("a kpis function that throws leaves the last good frame standing", () => {
  const { root, canvas, button, kpis, restore } = harness();
  try {
    let fail = false;
    const handle = mountResearchExplainer(root, {
      initialState: { n: 1 },
      actions: { step: (state) => ({ n: state.n + 1 }) },
      render: () => {
        canvas.draws += 1;
      },
      kpis: (state) => {
        if (fail) throw new Error("kpi boom");
        return { n: state.n, m: state.n * 10 };
      },
    });
    assert.equal(canvas.clears, 1);
    assert.equal(kpis.n.textContent, "1");
    fail = true;
    assert.throws(() => button.handlers.click(), /kpi boom/);
    assert.equal(handle.getState().n, 2);
    assert.equal(canvas.clears, 1);
    assert.equal(canvas.draws, 1);
    assert.equal(kpis.n.textContent, "1");
    assert.equal(kpis.m.textContent, "10");
    fail = false;
    button.handlers.click();
    assert.equal(handle.getState().n, 3);
    assert.equal(kpis.n.textContent, "3");
    assert.equal(kpis.m.textContent, "30");
    handle.destroy();
  } finally {
    restore();
  }
});

test("a readout value that cannot become text writes no readout at all", () => {
  const { root, canvas, button, kpis, restore } = harness();
  try {
    let fail = false;
    const bad = {
      toString() {
        throw new Error("text boom");
      },
    };
    const handle = mountResearchExplainer(root, {
      initialState: { n: 1 },
      actions: { step: (state) => ({ n: state.n + 1 }) },
      render: () => {},
      kpis: (state) => (fail ? { n: state.n, m: bad } : { n: state.n, m: state.n }),
    });
    fail = true;
    assert.throws(() => button.handlers.click(), /text boom/);
    assert.equal(canvas.clears, 1);
    assert.equal(kpis.n.textContent, "1");
    assert.equal(kpis.m.textContent, "1");
    handle.destroy();
  } finally {
    restore();
  }
});

test("a render function that throws still leaves readouts matching the state", () => {
  const { root, canvas, button, kpis, restore } = harness();
  try {
    let fail = false;
    const handle = mountResearchExplainer(root, {
      initialState: { n: 1 },
      actions: { step: (state) => ({ n: state.n + 1 }) },
      render: () => {
        canvas.draws += 1;
        if (fail) throw new Error("draw boom");
      },
      kpis: (state) => ({ n: state.n, m: state.n * 10 }),
    });
    fail = true;
    assert.throws(() => button.handlers.click(), /draw boom/);
    assert.equal(handle.getState().n, 2);
    assert.equal(canvas.clears, 2);
    assert.equal(kpis.n.textContent, "2");
    assert.equal(kpis.m.textContent, "20");
    handle.destroy();
  } finally {
    restore();
  }
});

test("one frame that throws does not end the tick loop", () => {
  const { root, kpis, frames, restore } = harness();
  try {
    let ticks = 0;
    let failDraw = false;
    const handle = mountResearchExplainer(root, {
      initialState: { n: 1 },
      tick: (state) => {
        ticks += 1;
        if (ticks === 1) throw new Error("tick boom");
        return { n: state.n + 1 };
      },
      render: () => {
        if (failDraw) throw new Error("draw boom");
      },
      kpis: (state) => ({ n: state.n }),
    });
    assert.equal(frames.length, 1);
    assert.throws(() => frames.shift()(), /tick boom/);
    assert.equal(frames.length, 1);
    assert.equal(handle.getState().n, 1);
    frames.shift()();
    assert.equal(frames.length, 1);
    assert.equal(handle.getState().n, 2);
    assert.equal(kpis.n.textContent, "2");
    failDraw = true;
    assert.throws(() => frames.shift()(), /draw boom/);
    assert.equal(frames.length, 1);
    assert.equal(handle.getState().n, 3);
    assert.equal(kpis.n.textContent, "3");
    failDraw = false;
    frames.shift()();
    assert.equal(handle.getState().n, 4);
    assert.equal(kpis.n.textContent, "4");
    handle.destroy();
  } finally {
    restore();
  }
});
