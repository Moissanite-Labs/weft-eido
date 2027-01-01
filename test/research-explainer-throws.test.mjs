import assert from "node:assert/strict";
import test from "node:test";
import { mountResearchExplainer } from "../src/research-explainer.js";

// Element stand-ins, so a test can make each host function throw in turn and
// read back what the canvas, the readouts, and the frame queue did. The root
// answers the selectors the mount reads — [data-stage] as an array, and any
// [data-name] or [data-name="value"] selector, interpolated ones included,
// by matching the stand-ins' dataset keys. A root only exposes the controls
// its config wires: the mount names every control that has no function
// handler, so a test that mounts no actions reads a root with no button.
function harness({ action = true, targets = ["n", "m"] } = {}) {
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
    name: "stage",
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
    { dataset: { kpi: "n" }, textContent: "start" },
    { dataset: { kpi: "m" }, textContent: "start" },
  ];
  const kpis = { n: kpiTargets[0], m: kpiTargets[1] };
  // A root only exposes the targets the config's kpis function covers: the
  // merged mount fails a target whose name has no value, so a test whose
  // kpis returns one key reads a root with that one target.
  const parts = [canvas, button, ...kpiTargets.filter((el) => targets.includes(el.dataset.kpi))];
  const root = {
    querySelector: (selector) => root.querySelectorAll(selector)[0] ?? null,
    querySelectorAll: (selector) => {
      if (selector === "[data-stage]") return [canvas];
      if (selector === "[data-action]") return action ? [button] : [];
      const match = selector.match(/^\[data-([a-z-]+)(?:="([^"]*)")?\]$/);
      if (match) {
        const key = match[1].replace(/-([a-z])/g, (_, letter) => letter.toUpperCase());
        return parts.filter((el) => {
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
  const { root, kpis, frames, restore } = harness({ action: false, targets: ["n"] });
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
