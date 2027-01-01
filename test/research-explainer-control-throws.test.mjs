import assert from "node:assert/strict";
import test from "node:test";
import { mountResearchExplainer } from "../src/research-explainer.js";

// Element stand-ins for all three controls, so a test can make each host
// function throw in turn and read back the visuals, the state, and the
// readout.
function harness() {
  const previousWindow = globalThis.window;
  const previousObserver = globalThis.ResizeObserver;
  globalThis.window = {
    devicePixelRatio: 1,
    matchMedia: () => ({ matches: false }),
    addEventListener: () => {},
    removeEventListener: () => {},
    requestAnimationFrame: () => 1,
    cancelAnimationFrame: () => {},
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
      // The merged control type check reads tagName and type, so the
      // stand-ins carry what a real type="button" button reports.
      tagName: "BUTTON",
      type: "button",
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
      getAttribute(name) {
        return element.attrs[name] ?? null;
      },
    };
    element.classList = {
      contains(name) {
        return element.classes.has(name);
      },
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
    // The merged range bounds check reads the input type, so the
    // stand-in carries type="range" the way a real range input does.
    type: "range",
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
  // The merged mount looks every control up with root.querySelectorAll
  // (never querySelector) and writes readouts through interpolated
  // selectors, so the stand-in root answers those and the output and
  // kpi carry the dataset names the name check reads.
  const output = { dataset: { rangeOutput: "radius" }, textContent: "start" };
  const kpi = { dataset: { kpi: "n" }, textContent: "start" };
  const root = {
    querySelectorAll: (selector) => {
      if (selector === "[data-stage]") return [canvas];
      if (selector === "[data-action]") return [action];
      if (selector === "[data-segment-group]") return [group];
      if (selector === "[data-segment]") return [segA, segB];
      if (selector === "input[data-range]" || selector === "[data-range]") return [input];
      if (selector === "[data-range-output]") return [output];
      if (selector === `[data-range-output="${output.dataset.rangeOutput}"]`) return [output];
      if (selector === "[data-kpi]") return [kpi];
      if (selector === `[data-kpi="${kpi.dataset.kpi}"]`) return [kpi];
      return [];
    },
  };
  const restore = () => {
    globalThis.window = previousWindow;
    globalThis.ResizeObserver = previousObserver;
  };
  return { root, canvas, action, segA, segB, input, output, kpi, restore };
}

test("a range function that throws puts the thumb back to the last landed value", () => {
  const { root, canvas, input, output, kpi, restore } = harness();
  try {
    let fail = false;
    const handle = mountResearchExplainer(root, {
      initialState: { radius: 2 },
      // No-op handlers for the other controls in the root: the merged
      // unwired check fails the mount while any present control has no
      // function handler.
      actions: { step: (state) => state },
      segment: (state) => state,
      range: (state, name, value) => {
        if (fail) throw new Error("range boom");
        return { radius: value };
      },
      render: () => {},
      kpis: (state) => ({ n: state.radius }),
    });
    input.value = "5";
    input.handlers.input();
    assert.equal(handle.getState().radius, 5);
    assert.equal(output.textContent, "5");
    assert.equal(input.style.props["--progress"], "50.0%");
    const clears = canvas.clears;
    fail = true;
    input.value = "9";
    assert.throws(() => input.handlers.input(), /range boom/);
    assert.equal(input.value, "5");
    assert.equal(output.textContent, "5");
    assert.equal(input.style.props["--progress"], "50.0%");
    assert.equal(handle.getState().radius, 5);
    assert.equal(kpi.textContent, "5");
    assert.equal(canvas.clears, clears);
  } finally {
    restore();
  }
});

test("a second throw reverts to the same landed value and a later good move lands", () => {
  const { root, input, output, kpi, restore } = harness();
  try {
    // The merged mount feeds the page's starting values through the
    // range function before the first render, so the throw flag starts
    // clear and is raised only after the mount returns. The no-op
    // action and segment handlers satisfy the unwired check.
    let fail = false;
    const handle = mountResearchExplainer(root, {
      initialState: { radius: 2 },
      actions: { step: (state) => state },
      segment: (state) => state,
      range: (state, name, value) => {
        if (fail) throw new Error("range boom");
        return { radius: value };
      },
      render: () => {},
      kpis: (state) => ({ n: state.radius }),
    });
    fail = true;
    input.value = "9";
    assert.throws(() => input.handlers.input(), /range boom/);
    assert.equal(input.value, "2");
    input.value = "7";
    assert.throws(() => input.handlers.input(), /range boom/);
    assert.equal(input.value, "2");
    assert.equal(output.textContent, "2");
    assert.equal(handle.getState().radius, 2);
    fail = false;
    input.value = "9";
    input.handlers.input();
    assert.equal(input.value, "9");
    assert.equal(output.textContent, "9");
    assert.equal(input.style.props["--progress"], "90.0%");
    assert.equal(handle.getState().radius, 9);
    assert.equal(kpi.textContent, "9");
  } finally {
    restore();
  }
});

test("a segment function that throws leaves the active mark and state where they were", () => {
  const { root, canvas, segA, segB, kpi, restore } = harness();
  try {
    // The merged mount feeds the active segment button through the
    // segment function before the first render, so the throw flag
    // starts clear and is raised only after the mount returns. The
    // no-op action and range handlers satisfy the unwired check.
    let fail = false;
    const handle = mountResearchExplainer(root, {
      initialState: { lens: "matrix" },
      actions: { step: (state) => state },
      segment: (state, group, value) => {
        if (fail) throw new Error("segment boom");
        return { lens: value };
      },
      range: (state) => state,
      render: () => {},
      kpis: (state) => ({ n: state.lens }),
    });
    fail = true;
    const clears = canvas.clears;
    assert.throws(() => segB.handlers.click(), /segment boom/);
    assert.equal(segA.classes.has("is-active"), true);
    assert.equal(segA.attrs["aria-pressed"], "true");
    assert.equal(segB.classes.has("is-active"), false);
    assert.equal(segB.attrs["aria-pressed"], "false");
    assert.equal(handle.getState().lens, "matrix");
    assert.equal(kpi.textContent, "matrix");
    assert.equal(canvas.clears, clears);
    fail = false;
    segB.handlers.click();
    assert.equal(segB.classes.has("is-active"), true);
    assert.equal(handle.getState().lens, "causal");
    assert.equal(kpi.textContent, "causal");
  } finally {
    restore();
  }
});

test("an action that throws leaves the state and readout where they were", () => {
  const { root, canvas, action, kpi, restore } = harness();
  try {
    // The action handler is not called at mount (only segment and range
    // functions are fed), so the throw flag can start raised. The no-op
    // segment and range handlers satisfy the merged unwired check for
    // the other controls in the root.
    let fail = true;
    const handle = mountResearchExplainer(root, {
      initialState: { n: 1 },
      actions: {
        step: (state) => {
          if (fail) throw new Error("action boom");
          return { n: state.n + 1 };
        },
      },
      segment: (state) => state,
      range: (state) => state,
      render: () => {},
      kpis: (state) => ({ n: state.n }),
    });
    const clears = canvas.clears;
    assert.throws(() => action.handlers.click(), /action boom/);
    assert.equal(handle.getState().n, 1);
    assert.equal(kpi.textContent, "1");
    assert.equal(canvas.clears, clears);
    fail = false;
    action.handlers.click();
    assert.equal(handle.getState().n, 2);
    assert.equal(kpi.textContent, "2");
  } finally {
    restore();
  }
});
