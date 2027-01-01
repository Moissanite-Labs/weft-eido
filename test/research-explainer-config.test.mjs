import assert from "node:assert/strict";
import test from "node:test";
import { mountResearchExplainer } from "../src/research-explainer.js";

// Element stand-ins, so a test can hand mount a config of any shape and read
// back what was registered, observed, drawn, and written. The root answers
// the selectors the mount reads — [data-stage] as an array, and any
// [data-name] or [data-name="value"] selector, interpolated ones included,
// by matching the stand-ins' dataset keys. A root only exposes the controls
// its config wires: the mount names every control that has no function
// handler, so a test that mounts no actions reads a root with no button.
function harness({ action = true } = {}) {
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
    // The control-type check reads the tag and type, so the stand-in
    // answers them the way the shipped page's button does.
    tagName: "BUTTON",
    type: "button",
    handlers: {},
    addEventListener(type, handler) {
      button.handlers[type] = handler;
    },
    removeEventListener(type, handler) {
      if (button.handlers[type] === handler) delete button.handlers[type];
    },
  };
  const kpiTargets = [
    { dataset: { kpi: "0" }, textContent: "start0" },
    { dataset: { kpi: "n" }, textContent: "start" },
  ];
  const kpis = { 0: kpiTargets[0], n: kpiTargets[1] };
  // The merged mount fails a KPI target whose name has no value, so the
  // root exposes only the targets a test's kpis function covers. The "0"
  // target stays hidden unless a test unhides it: it exists to catch a
  // string kpis return read as entries named by index, which the shape
  // check now rejects before any target is read. A test changes the
  // exposure between mounts through this set.
  const hidden = new Set([kpiTargets[0]]);
  const parts = [canvas, button, ...kpiTargets];
  const root = {
    querySelector: (selector) => root.querySelectorAll(selector)[0] ?? null,
    querySelectorAll: (selector) => {
      if (selector === "[data-stage]") return [canvas];
      if (selector === "[data-action]") return action ? [button] : [];
      const match = selector.match(/^\[data-([a-z-]+)(?:="([^"]*)")?\]$/);
      if (match) {
        const key = match[1].replace(/-([a-z])/g, (_, letter) => letter.toUpperCase());
        return parts.filter((el) => {
          if (hidden.has(el)) return false;
          const value = el.dataset?.[key];
          if (value === undefined) return false;
          return match[2] === undefined || value === match[2];
        });
      }
      return [];
    },
  };
  const restore = () => {
    globalThis.window = previousWindow;
    globalThis.ResizeObserver = previousObserver;
  };
  return { root, canvas, button, kpis, hidden, watched, frames, restore };
}

test("a config with non-function callbacks fails at mount and wires nothing", () => {
  // A root with no controls: the wiring check names a control whose handler
  // is not a function before the config shape check runs, so this test reads
  // a root with no button and asserts the config shape error itself.
  const { root, canvas, button, watched, frames, restore } = harness({ action: false });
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
    const { root, kpis, restore } = harness({ action: false });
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
  const { root, kpis, hidden, restore } = harness({ action: false });
  try {
    // A null kpis return means no readouts, so the root exposes no KPI
    // target for this mount: the merged mount fails a target whose name
    // has no value, and a null return supplies none.
    hidden.add(kpis.n);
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
    // The second mount supplies a value for the one target it exposes.
    hidden.delete(kpis.n);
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
