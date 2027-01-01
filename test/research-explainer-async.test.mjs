import assert from "node:assert/strict";
import test from "node:test";
import { mountResearchExplainer } from "../src/research-explainer.js";

// Element stand-ins for all three controls plus a frame queue, so a test
// can make each host function async in turn and read back the visuals,
// the state, the readout, and the pending frames. The root answers the
// selectors the mount reads — [data-stage] as an array, input[data-range],
// and any [data-name] or [data-name="value"] selector, interpolated ones
// included, by matching the stand-ins' dataset keys. A root only exposes
// the controls its config wires: the mount names every control that has
// no function handler, so each test reads a root with just the controls
// its config handles.
function element(dataset = {}) {
  const el = {
    dataset,
    handlers: {},
    attrs: {},
    classes: new Set(),
    textContent: "",
    style: {
      props: {},
      setProperty(name, value) {
        el.style.props[name] = value;
      },
      getPropertyValue(name) {
        return el.style.props[name] ?? "";
      },
    },
    classList: {
      toggle(name, on) {
        if (on) el.classes.add(name);
        else el.classes.delete(name);
      },
      contains: (name) => el.classes.has(name),
    },
    setAttribute(name, value) {
      el.attrs[name] = value;
    },
    getAttribute(name) {
      return el.attrs[name] ?? null;
    },
    addEventListener(type, handler) {
      el.handlers[type] = handler;
    },
    removeEventListener(type, handler) {
      if (el.handlers[type] === handler) delete el.handlers[type];
    },
  };
  return el;
}

function harness({ action = false, segments = false, range = false } = {}) {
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
  // The control-type and range-type checks read the tag and type, so the
  // stand-ins answer them the way the shipped page's controls do.
  const actionEl = element({ action: "step" });
  actionEl.tagName = "BUTTON";
  actionEl.type = "button";
  const segA = element({ segment: "matrix" });
  segA.tagName = "BUTTON";
  segA.type = "button";
  segA.classes.add("is-active");
  segA.attrs["aria-pressed"] = "true";
  const segB = element({ segment: "causal" });
  segB.tagName = "BUTTON";
  segB.type = "button";
  segB.attrs["aria-pressed"] = "false";
  const group = element({ segmentGroup: "lens" });
  group.querySelectorAll = () => [segA, segB];
  const input = element({ range: "radius" });
  input.tagName = "INPUT";
  input.type = "range";
  input.min = "0";
  input.max = "10";
  input.value = "2";
  const output = element({ rangeOutput: "radius" });
  output.textContent = "start";
  const kpi = element({ kpi: "n" });
  kpi.textContent = "start";
  const parts = [
    canvas,
    ...(action ? [actionEl] : []),
    ...(segments ? [group, segA, segB] : []),
    ...(range ? [input, output] : []),
    kpi,
  ];
  const root = {
    querySelector: (selector) => root.querySelectorAll(selector)[0] ?? null,
    querySelectorAll: (selector) => {
      if (selector === "[data-stage]") return [canvas];
      if (selector === "input[data-range]") return range ? [input] : [];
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
  const flush = () => {
    const callbacks = [...frames.values()];
    frames.clear();
    for (const callback of callbacks) callback();
  };
  const restore = () => {
    globalThis.window = previousWindow;
    globalThis.ResizeObserver = previousObserver;
  };
  return {
    root,
    canvas,
    action: actionEl,
    segA,
    segB,
    input,
    output,
    kpi,
    frames,
    flush,
    restore,
  };
}

test("an async action fails naming the action and leaves the state where it was", async () => {
  const { root, canvas, action, kpi, restore } = harness({ action: true });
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
  const { root, canvas, segA, segB, input, output, kpi, restore } = harness({
    segments: true,
    range: true,
  });
  try {
    // The mount feeds the active segment button and the range input through
    // the host functions before the first render, and a promise from those
    // calls fails the mount, so the functions start synchronous and turn
    // async only after the mount, at the calls this test makes.
    let fail = false;
    const handle = mountResearchExplainer(root, {
      initialState: { lens: "matrix", radius: 2 },
      segment: (state, group, value) =>
        fail ? Promise.resolve({ ...state, lens: value }) : { ...state, lens: value },
      range: (state, name, value) =>
        fail ? Promise.resolve({ ...state, radius: value }) : { ...state, radius: value },
      render: () => {},
      kpis: (state) => ({ n: state.lens }),
    });
    fail = true;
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
