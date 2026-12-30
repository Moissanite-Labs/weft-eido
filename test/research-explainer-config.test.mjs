import assert from "node:assert/strict";
import test from "node:test";
import { mountResearchExplainer } from "../src/research-explainer.js";

// Element stand-ins, so a test can hand mount a config of any shape and read
// back what was registered, observed, drawn, and written.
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
  const kpis = {
    0: { textContent: "start0" },
    n: { textContent: "start" },
  };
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

test("a config with non-function callbacks fails at mount and wires nothing", () => {
  const { root, canvas, button, watched, frames, restore } = harness();
  try {
    assert.throws(
      () =>
        mountResearchExplainer(root, {
          initialState: { n: 1 },
          actions: { step: "step" },
          segment: "lens",
          range: "radius",
          kpis: "n",
          render: "draw",
          tick: "tick",
          canvasOptions: [],
        }),
      (error) => {
        assert.match(error.message, /canvasOptions must be a plain object, got an array/);
        assert.match(error.message, /actions\.step must be a function, got a string/);
        assert.match(error.message, /segment must be a function, got a string/);
        assert.match(error.message, /range must be a function, got a string/);
        assert.match(error.message, /kpis must be a function, got a string/);
        assert.match(error.message, /render must be a function, got a string/);
        assert.match(error.message, /tick must be a function, got a string/);
        return true;
      },
    );
    assert.deepEqual(button.handlers, {});
    assert.deepEqual(watched, []);
    assert.deepEqual(frames, []);
    assert.equal(canvas.clears, 0);
    assert.throws(
      () => mountResearchExplainer(root, "config"),
      /config must be a plain object, got a string/,
    );
    assert.throws(
      () => mountResearchExplainer(root, { actions: new Map() }),
      /actions must be a plain object, got a object/,
    );
  } finally {
    restore();
  }
});

test("a kpis return that is not a plain object fails and writes no readout", () => {
  for (const bad of ["n=2", ["2"], 42, true, new Map([["n", "2"]])]) {
    const { root, kpis, restore } = harness();
    try {
      assert.throws(
        () =>
          mountResearchExplainer(root, {
            initialState: { n: 1 },
            kpis: () => bad,
          }),
        /kpis must return a plain object, null, or undefined/,
      );
      assert.equal(kpis.n.textContent, "start");
      assert.equal(kpis[0].textContent, "start0");
    } finally {
      restore();
    }
  }
  const { root, button, kpis, restore } = harness();
  try {
    let values = { n: "1" };
    const handle = mountResearchExplainer(root, {
      initialState: { n: 1 },
      actions: { step: (state) => ({ n: state.n + 1 }) },
      kpis: () => values,
    });
    assert.equal(kpis.n.textContent, "1");
    values = "n=2";
    assert.throws(() => button.handlers.click(), /kpis must return a plain object/);
    assert.equal(kpis.n.textContent, "1");
    assert.equal(kpis[0].textContent, "start0");
    handle.destroy();
  } finally {
    restore();
  }
});

test("null callbacks and a null kpis return count as absent", () => {
  const { root, kpis, restore } = harness();
  try {
    const handle = mountResearchExplainer(root, {
      initialState: { n: 1 },
      actions: null,
      segment: null,
      range: null,
      render: null,
      tick: null,
      canvasOptions: null,
      kpis: () => null,
    });
    assert.equal(kpis.n.textContent, "start");
    handle.render();
    assert.equal(kpis.n.textContent, "start");
    handle.destroy();
    const second = mountResearchExplainer(root, {
      initialState: { n: 2 },
      kpis: (state) => ({ n: state.n }),
    });
    assert.equal(kpis.n.textContent, "2");
    second.destroy();
  } finally {
    restore();
  }
});

test("a number state and falsy action returns keep working", () => {
  const { root, button, kpis, restore } = harness();
  try {
    const handle = mountResearchExplainer(root, {
      initialState: 1,
      actions: { step: (state) => state + 1 },
      kpis: (state) => ({ n: state }),
    });
    assert.equal(handle.getState(), 1);
    assert.equal(kpis.n.textContent, "1");
    button.handlers.click();
    assert.equal(handle.getState(), 2);
    assert.equal(kpis.n.textContent, "2");
    handle.destroy();
    const zero = mountResearchExplainer(root, {
      initialState: 5,
      actions: { step: () => 0 },
      kpis: (state) => ({ n: state }),
    });
    button.handlers.click();
    assert.equal(zero.getState(), 0);
    assert.equal(kpis.n.textContent, "0");
    zero.destroy();
  } finally {
    restore();
  }
});
