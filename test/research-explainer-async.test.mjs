import assert from "node:assert/strict";
import test from "node:test";
import { mountResearchExplainer } from "../src/research-explainer.js";

// Element stand-ins for all three controls plus a frame queue, so a test
// can make each host function async in turn and read back the visuals,
// the state, the readout, and the pending frames.
function harness() {
  const previousWindow = globalThis.window;
  const previousObserver = globalThis.ResizeObserver;
  const frames = new Map();
  let nextId = 1;
  globalThis.window = {
    devicePixelRatio: 1,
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
    observe() {}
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
  const button = (dataset) => {
    const element = {
      dataset,
      handlers: {},
      attrs: {},
      classes: new Set(),
      addEventListener(type, handler) {
        element.handlers[type] = handler;
      },
      removeEventListener() {},
      setAttribute(name, value) {
        element.attrs[name] = value;
      },
    };
    element.classList = {
      toggle(name, on) {
        if (on) element.classes.add(name);
        else element.classes.delete(name);
      },
    };
    return element;
  };
  const action = button({ action: "step" });
  const segA = button({ segment: "matrix" });
  segA.classes.add("is-active");
  segA.attrs["aria-pressed"] = "true";
  const segB = button({ segment: "causal" });
  segB.attrs["aria-pressed"] = "false";
  const group = {
    dataset: { segmentGroup: "lens" },
    querySelectorAll: () => [segA, segB],
  };
  const input = {
    dataset: { range: "radius" },
    min: "0",
    max: "10",
    value: "2",
    handlers: {},
    style: {
      props: {},
      setProperty(name, value) {
        input.style.props[name] = value;
      },
    },
    addEventListener(type, handler) {
      input.handlers[type] = handler;
    },
    removeEventListener() {},
  };
  const output = { textContent: "start" };
  const kpi = { textContent: "start" };
  const root = {
    querySelector: (selector) => {
      if (selector === "[data-stage]") return canvas;
      if (selector.includes("data-range-output")) return output;
      if (selector.includes("data-kpi")) return kpi;
      return null;
    },
    querySelectorAll: (selector) => {
      if (selector === "[data-action]") return [action];
      if (selector === "[data-segment-group]") return [group];
      if (selector === "input[data-range]") return [input];
      return [];
    },
  };
  const flush = () => {
    const callbacks = [...frames.values()];
    frames.clear();
    for (const callback of callbacks) callback();
  };
  const restore = () => {
    globalThis.window = previousWindow;
    globalThis.ResizeObserver = previousObserver;
  };
  return { root, canvas, action, segA, segB, input, output, kpi, frames, flush, restore };
}

test("an async action fails naming the action and leaves the state where it was", async () => {
  const { root, canvas, action, kpi, restore } = harness();
  const rejections = [];
  const onRejection = (error) => rejections.push(error);
  process.on("unhandledRejection", onRejection);
  try {
    let mode = "async";
    const handle = mountResearchExplainer(root, {
      initialState: { n: 1 },
      actions: {
        step: (state) => {
          if (mode === "async") return Promise.resolve({ n: state.n + 1 });
          if (mode === "reject") return Promise.reject(new Error("async boom"));
          return { n: state.n + 1 };
        },
      },
      render: () => {},
      kpis: (state) => ({ n: state.n }),
    });
    const clears = canvas.clears;
    assert.throws(() => action.handlers.click(), /action "step" must not be a promise/);
    assert.equal(handle.getState().n, 1);
    assert.equal(kpi.textContent, "1");
    assert.equal(canvas.clears, clears);
    mode = "reject";
    assert.throws(() => action.handlers.click(), /action "step" must not be a promise/);
    assert.equal(handle.getState().n, 1);
    await new Promise((resolve) => setTimeout(resolve, 10));
    assert.deepEqual(rejections, []);
    mode = "sync";
    action.handlers.click();
    assert.equal(handle.getState().n, 2);
    assert.equal(kpi.textContent, "2");
  } finally {
    process.removeListener("unhandledRejection", onRejection);
    restore();
  }
});

test("async segment and range functions fail and leave the visuals where they were", () => {
  const { root, canvas, segA, segB, input, output, kpi, restore } = harness();
  try {
    let fail = true;
    const handle = mountResearchExplainer(root, {
      initialState: { lens: "matrix", radius: 2 },
      segment: (state, group, value) =>
        fail ? Promise.resolve({ ...state, lens: value }) : { ...state, lens: value },
      range: (state, name, value) =>
        fail ? Promise.resolve({ ...state, radius: value }) : { ...state, radius: value },
      render: () => {},
      kpis: (state) => ({ n: state.lens }),
    });
    const clears = canvas.clears;
    assert.throws(() => segB.handlers.click(), /segment must not be a promise/);
    assert.equal(segA.classes.has("is-active"), true);
    assert.equal(segB.classes.has("is-active"), false);
    assert.equal(segB.attrs["aria-pressed"], "false");
    assert.equal(handle.getState().lens, "matrix");
    input.value = "9";
    assert.throws(() => input.handlers.input(), /range must not be a promise/);
    assert.equal(input.value, "2");
    assert.equal(output.textContent, "2");
    assert.equal(input.style.props["--progress"], "20.0%");
    assert.equal(handle.getState().radius, 2);
    assert.equal(kpi.textContent, "matrix");
    assert.equal(canvas.clears, clears);
    fail = false;
    segB.handlers.click();
    assert.equal(segB.classes.has("is-active"), true);
    assert.equal(handle.getState().lens, "causal");
    input.value = "9";
    input.handlers.input();
    assert.equal(input.value, "9");
    assert.equal(output.textContent, "9");
    assert.equal(handle.getState().radius, 9);
  } finally {
    restore();
  }
});

test("an async tick fails once, stops the loop, and leaves the last good frame", () => {
  const { root, canvas, kpi, frames, flush, restore } = harness();
  try {
    let ticks = 0;
    const handle = mountResearchExplainer(root, {
      initialState: { n: 0 },
      tick: (state) => {
        ticks += 1;
        return Promise.resolve({ n: state.n + 1 });
      },
      render: () => {},
      kpis: (state) => ({ n: state.n }),
    });
    assert.equal(frames.size, 1);
    assert.equal(kpi.textContent, "0");
    const clears = canvas.clears;
    assert.throws(() => flush(), /tick must not be a promise/);
    assert.equal(ticks, 1);
    assert.equal(handle.getState().n, 0);
    assert.equal(kpi.textContent, "0");
    assert.equal(canvas.clears, clears);
    assert.equal(frames.size, 0);
  } finally {
    restore();
  }
});

test("async render and kpis fail naming the callback, and a promise initialState fails at mount", () => {
  const first = harness();
  try {
    let mode = "sync";
    const handle = mountResearchExplainer(first.root, {
      initialState: { n: 7 },
      render: () => (mode === "render" ? Promise.resolve() : undefined),
      kpis: (state) => (mode === "kpis" ? Promise.resolve({ n: state.n }) : { n: state.n }),
    });
    assert.equal(first.kpi.textContent, "7");
    mode = "render";
    assert.throws(() => handle.render(), /render must not be a promise/);
    assert.equal(first.kpi.textContent, "7");
    mode = "kpis";
    assert.throws(() => handle.render(), /kpis must not be a promise/);
    assert.equal(first.kpi.textContent, "7");
    mode = "sync";
    handle.render();
    assert.equal(first.kpi.textContent, "7");
  } finally {
    first.restore();
  }
  const second = harness();
  try {
    assert.throws(
      () =>
        mountResearchExplainer(second.root, {
          initialState: Promise.resolve({ n: 3 }),
          render: () => {},
          kpis: (state) => ({ n: state.n }),
        }),
      /initialState must not be a promise/,
    );
    assert.deepEqual(second.action.handlers, {});
    assert.deepEqual(second.input.handlers, {});
    assert.equal(second.canvas.clears, 0);
    const handle = mountResearchExplainer(second.root, {
      initialState: { n: 3, pending: Promise.resolve(1) },
      render: () => {},
      kpis: (state) => ({ n: state.n }),
    });
    assert.equal(handle.getState().n, 3);
    assert.equal(second.kpi.textContent, "3");
  } finally {
    second.restore();
  }
});
