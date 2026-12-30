import assert from "node:assert/strict";
import test from "node:test";
import { mountResearchExplainer } from "../src/research-explainer.js";

// Element stand-ins, so a test can hand mount a config with any keys and read
// back what was registered, observed, drawn, and written.
function harness() {
  const previousWindow = globalThis.window;
  const previousObserver = globalThis.ResizeObserver;
  const frames = [];
  globalThis.window = {
    devicePixelRatio: 3,
    matchMedia: () => ({ matches: false }),
    addEventListener: () => {},
    removeEventListener: () => {},
    requestAnimationFrame: (callback) => {
      frames.push(callback);
      return frames.length;
    },
    cancelAnimationFrame: () => {},
  };
  const watched = [];
  globalThis.ResizeObserver = class {
    observe(el) {
      watched.push(el.name);
    }
    disconnect() {}
  };
  const canvas = {
    name: "stage",
    clientWidth: 100,
    clientHeight: 50,
    width: 0,
    height: 0,
    clears: 0,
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
  const kpis = { n: { textContent: "start" } };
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
  return { root, canvas, button, kpis, watched, frames, restore };
}

test("mistyped config keys fail at mount, name every gap, and wire nothing", () => {
  const { root, canvas, button, kpis, watched, frames, restore } = harness();
  try {
    assert.throws(
      () =>
        mountResearchExplainer(root, {
          initialstate: { n: 9 },
          action: { step: (state) => state },
          kpi: (state) => ({ n: state.n }),
          onTick: (state) => state,
          canvasoptions: { maxPixelRatio: 1 },
          render: () => {},
        }),
      (error) => {
        assert.match(error.message, /unknown key "initialstate"/);
        assert.match(error.message, /unknown key "action"/);
        assert.match(error.message, /unknown key "kpi"/);
        assert.match(error.message, /unknown key "onTick"/);
        assert.match(error.message, /unknown key "canvasoptions"/);
        assert.match(error.message, /known keys: initialState, actions/);
        return true;
      },
    );
    assert.deepEqual(button.handlers, {});
    assert.deepEqual(watched, []);
    assert.deepEqual(frames, []);
    assert.equal(canvas.clears, 0);
    assert.equal(kpis.n.textContent, "start");
  } finally {
    restore();
  }
});

test("an unknown canvasOptions key fails at mount and the known key sizes the canvas", () => {
  const { root, canvas, watched, restore } = harness();
  try {
    assert.throws(
      () =>
        mountResearchExplainer(root, {
          initialState: { n: 1 },
          canvasOptions: { maxpixelratio: 1 },
          render: () => {},
        }),
      /unknown canvasOptions key "maxpixelratio"/,
    );
    assert.deepEqual(watched, []);
    assert.equal(canvas.clears, 0);
    const handle = mountResearchExplainer(root, {
      initialState: { n: 1 },
      canvasOptions: { maxPixelRatio: 1 },
      render: () => {},
    });
    assert.equal(canvas.width, 100);
    assert.equal(canvas.height, 50);
    handle.destroy();
  } finally {
    restore();
  }
});

test("all eight known keys mount and each one runs", () => {
  const { root, canvas, button, kpis, frames, restore } = harness();
  try {
    const handle = mountResearchExplainer(root, {
      initialState: { n: 1 },
      actions: { step: (state) => ({ n: state.n + 1 }) },
      segment: (state) => state,
      range: (state) => state,
      kpis: (state) => ({ n: state.n }),
      render: () => {},
      tick: (state) => state,
      canvasOptions: { maxPixelRatio: 1 },
    });
    assert.equal(kpis.n.textContent, "1");
    assert.equal(canvas.width, 100);
    assert.equal(frames.length, 1);
    button.handlers.click();
    assert.equal(handle.getState().n, 2);
    assert.equal(kpis.n.textContent, "2");
    handle.destroy();
  } finally {
    restore();
  }
});

test("an unknown key with an undefined value fails, hidden keys stay ignored", () => {
  const { root, kpis, restore } = harness();
  try {
    assert.throws(
      () =>
        mountResearchExplainer(root, {
          initialState: { n: 1 },
          kpi: undefined,
          kpis: (state) => ({ n: state.n }),
          render: () => {},
        }),
      /unknown key "kpi"/,
    );
    const config = {
      initialState: { n: 1 },
      kpis: (state) => ({ n: state.n }),
      render: () => {},
      [Symbol("label")]: "demo",
    };
    Object.defineProperty(config, "label", { value: "demo", enumerable: false });
    const handle = mountResearchExplainer(root, config);
    assert.equal(kpis.n.textContent, "1");
    handle.destroy();
  } finally {
    restore();
  }
});
