import assert from "node:assert/strict";
import test from "node:test";
import {
  fitCanvasToDisplaySize,
  mountResearchExplainer,
} from "../src/research-explainer.js";

// Element stand-ins at device pixel ratio 3 on a 100 by 50 canvas, so a
// cap of 1, 2, or 3 reads back as a canvas 100, 200, or 300 wide. The
// harness records wired handlers, observed canvases, and booked frames,
// so a failed mount can prove it left nothing behind.
function harness() {
  const previousWindow = globalThis.window;
  const previousObserver = globalThis.ResizeObserver;
  const frames = new Map();
  const observed = [];
  let nextId = 1;
  globalThis.window = {
    devicePixelRatio: 3,
    matchMedia: () => ({ matches: false }),
    addEventListener: () => {},
    removeEventListener: () => {},
    requestAnimationFrame: (callback) => {
      const id = nextId;
      nextId += 1;
      frames.set(id, callback);
      return id;
    },
    cancelAnimationFrame: (id) => frames.delete(id),
  };
  globalThis.ResizeObserver = class {
    observe(element) {
      observed.push(element);
    }
    disconnect() {}
  };
  const canvas = { clientWidth: 100, clientHeight: 50, width: 0, height: 0, clears: 0 };
  canvas.ctx = {
    setTransform() {},
    clearRect() {
      canvas.clears += 1;
    },
  };
  canvas.getContext = () => canvas.ctx;
  const action = {
    dataset: { action: "step" },
    // The control-type check reads the tag and type, so the stand-in
    // answers them the way the shipped page's button does.
    tagName: "BUTTON",
    type: "button",
    handlers: {},
    addEventListener(type, handler) {
      action.handlers[type] = handler;
    },
    removeEventListener(type) {
      delete action.handlers[type];
    },
  };
  const kpi = { dataset: { kpi: "n" }, textContent: "start" };
  // The merged mount reads the stage through querySelectorAll, checks a
  // dataset name off every control and readout, and writes KPIs through
  // interpolated selectors, so the stand-ins answer those selectors.
  const root = {
    querySelectorAll: (selector) => {
      if (selector === "[data-stage]") return [canvas];
      if (selector === "[data-action]") return [action];
      if (selector === "[data-kpi]") return [kpi];
      const kpiName = /^\[data-kpi="([^"]*)"\]$/.exec(selector);
      if (kpiName) return kpi.dataset.kpi === kpiName[1] ? [kpi] : [];
      return [];
    },
  };
  const restore = () => {
    globalThis.window = previousWindow;
    globalThis.ResizeObserver = previousObserver;
  };
  return { root, canvas, action, kpi, frames, observed, restore };
}

function config(extra = {}) {
  return {
    initialState: { n: 1 },
    actions: { step: (state) => ({ n: state.n + 1 }) },
    render: () => {},
    kpis: (state) => ({ n: state.n }),
    ...extra,
  };
}

test("a bad maxPixelRatio fails at mount naming the option, with nothing wired", () => {
  const bad = [NaN, Infinity, -Infinity, "wide", "3", {}, [], true, Symbol("cap")];
  for (const value of bad) {
    const { root, canvas, action, kpi, frames, observed, restore } = harness();
    try {
      assert.throws(
        () =>
          mountResearchExplainer(
            root,
            config({
              canvasOptions: { maxPixelRatio: value },
              tick: (state) => ({ n: state.n + 1 }),
            }),
          ),
        /canvasOptions\.maxPixelRatio must be a finite number/,
        `cap ${String(value)}`,
      );
      assert.equal(action.handlers.click, undefined, `cap ${String(value)} wired`);
      assert.equal(observed.length, 0, `cap ${String(value)} observed`);
      assert.equal(frames.size, 0, `cap ${String(value)} booked a frame`);
      assert.equal(canvas.width, 0);
      assert.equal(kpi.textContent, "start");
    } finally {
      restore();
    }
  }
});

test("finite caps clamp, absent and null caps take the default, null options mount", () => {
  const cases = [
    [{ maxPixelRatio: 1 }, 100],
    [{ maxPixelRatio: 2.5 }, 250],
    [{ maxPixelRatio: 3 }, 300],
    [{ maxPixelRatio: 0 }, 100],
    [{ maxPixelRatio: -2 }, 100],
    [{ maxPixelRatio: 99 }, 300],
    [{ maxPixelRatio: null }, 200],
    [{ maxPixelRatio: undefined }, 200],
    [{}, 200],
    [null, 200],
    [undefined, 200],
  ];
  for (const [canvasOptions, width] of cases) {
    const { root, canvas, kpi, restore } = harness();
    try {
      const handle = mountResearchExplainer(root, config({ canvasOptions }));
      assert.equal(canvas.width, width, `options ${JSON.stringify(canvasOptions)}`);
      assert.equal(kpi.textContent, "1");
      handle.destroy();
    } finally {
      restore();
    }
  }
});

test("mutating the options object after mount changes nothing", () => {
  const { root, canvas, action, kpi, restore } = harness();
  try {
    const canvasOptions = { maxPixelRatio: 2 };
    const handle = mountResearchExplainer(root, config({ canvasOptions }));
    assert.equal(canvas.width, 200);
    canvasOptions.maxPixelRatio = NaN;
    action.handlers.click();
    assert.equal(handle.getState().n, 2);
    assert.equal(kpi.textContent, "2");
    assert.equal(canvas.width, 200);
    canvasOptions.maxPixelRatio = 4;
    handle.render();
    assert.equal(canvas.width, 200);
    handle.destroy();
  } finally {
    restore();
  }
});

test("fitCanvasToDisplaySize checks the cap directly and guards the device ratio", () => {
  const { canvas, restore } = harness();
  try {
    assert.deepEqual(fitCanvasToDisplaySize(canvas), { width: 200, height: 100, ratio: 2 });
    assert.deepEqual(fitCanvasToDisplaySize(canvas, null), {
      width: 200,
      height: 100,
      ratio: 2,
    });
    assert.deepEqual(fitCanvasToDisplaySize(canvas, { maxPixelRatio: 1 }), {
      width: 100,
      height: 50,
      ratio: 1,
    });
    for (const value of [NaN, Infinity, "wide", Symbol("cap")]) {
      assert.throws(
        () => fitCanvasToDisplaySize(canvas, { maxPixelRatio: value }),
        /canvasOptions\.maxPixelRatio must be a finite number/,
        `cap ${String(value)}`,
      );
    }
    for (const deviceRatio of [Infinity, NaN, 0, -2]) {
      globalThis.window.devicePixelRatio = deviceRatio;
      assert.equal(
        fitCanvasToDisplaySize(canvas, { maxPixelRatio: 4 }).ratio,
        1,
        `device ratio ${deviceRatio}`,
      );
    }
    globalThis.window.devicePixelRatio = 3;
    assert.equal(fitCanvasToDisplaySize(canvas, { maxPixelRatio: 4 }).ratio, 3);
  } finally {
    restore();
  }
});
