import assert from "node:assert/strict";
import test from "node:test";
import { mountResearchExplainer } from "../src/research-explainer.js";

// Element stand-ins that keep every registered handler, so a mount that
// fails validation can be checked for handlers left behind.
function element(dataset = {}, buttons = []) {
  const el = {
    dataset,
    textContent: "start",
    listeners: {},
    attrs: {},
    active: false,
    value: "1",
    min: "0",
    max: "10",
    style: { setProperty: () => {} },
    classList: {
      contains: (name) => name === "is-active" && el.active,
      toggle: (name, on) => { if (name === "is-active") el.active = !!on; },
    },
    getAttribute: (name) => el.attrs[name] ?? null,
    setAttribute: (name, value) => { el.attrs[name] = value; },
    addEventListener(type, fn) {
      (el.listeners[type] ??= []).push(fn);
    },
    removeEventListener(type, fn) {
      el.listeners[type] = (el.listeners[type] ?? []).filter((other) => other !== fn);
    },
    fire(type) {
      for (const fn of [...(el.listeners[type] ?? [])]) fn();
    },
    querySelectorAll: (selector) => (selector === "button[data-segment]" ? buttons : []),
  };
  return el;
}

function canvas() {
  return {
    clientWidth: 100,
    clientHeight: 50,
    width: 0,
    height: 0,
    getContext: () => ({ setTransform: () => {}, clearRect: () => {} }),
  };
}

function harness({ stages, segments = [], groups = [], ranges = [], rangeInputs = [] } = {}) {
  const previousWindow = globalThis.window;
  const previousObserver = globalThis.ResizeObserver;
  const observer = { observed: 0 };
  globalThis.window = {
    devicePixelRatio: 1,
    matchMedia: () => ({ matches: true }),
    addEventListener: () => {},
    removeEventListener: () => {},
    requestAnimationFrame: () => 1,
    cancelAnimationFrame: () => {},
  };
  globalThis.ResizeObserver = class {
    observe() { observer.observed += 1; }
    disconnect() {}
  };
  const stageList = stages ?? [canvas()];
  const root = {
    querySelector: (selector) => (selector === "[data-stage]" ? stageList[0] ?? null : null),
    querySelectorAll: (selector) => {
      if (selector === "[data-stage]") return stageList;
      if (selector === "[data-segment]") return segments;
      if (selector === "[data-segment-group]") return groups;
      if (selector === "[data-range]") return ranges;
      if (selector === "input[data-range]") return rangeInputs;
      return [];
    },
  };
  return {
    root,
    observer,
    restore() {
      globalThis.window = previousWindow;
      globalThis.ResizeObserver = previousObserver;
    },
  };
}

function config(calls = []) {
  return {
    initialState: {},
    segment: (state, name, value) => { calls.push([name, value]); return { ...state, [name]: value }; },
    range: (state, name, value) => { calls.push([name, value]); return { ...state, [name]: value }; },
    render: () => { calls.push(["render"]); },
  };
}

test("a second stage canvas and a non-canvas stage fail at mount", () => {
  const calls = [];
  const action = element({ action: "step" });
  let h = harness({ stages: [canvas(), canvas()] });
  try {
    assert.throws(
      () => mountResearchExplainer(h.root, config(calls)),
      /2 \[data-stage\] elements, needs exactly one/,
    );
    assert.equal(h.observer.observed, 0);
    assert.deepEqual(calls, []);
  } finally {
    h.restore();
  }

  h = harness({ stages: [{ clientWidth: 100, clientHeight: 50 }] });
  try {
    assert.throws(
      () => mountResearchExplainer(h.root, config(calls)),
      /\[data-stage\] is not a canvas/,
    );
    assert.equal(action.listeners.click, undefined);
  } finally {
    h.restore();
  }
});

test("a segment element in no group fails at mount and registers nothing", () => {
  const calls = [];
  const inGroup = element({ segment: "causal" });
  const orphan = element({ segment: "matrix" });
  const notAButton = element({ segment: "parametric" });
  const group = element({ segmentGroup: "lens" }, [inGroup]);
  const h = harness({ segments: [inGroup, orphan, notAButton], groups: [group] });
  try {
    assert.throws(
      () => mountResearchExplainer(h.root, config(calls)),
      /segment "matrix" sits in no group, segment "parametric" sits in no group/,
    );
    assert.equal(inGroup.listeners.click, undefined);
    assert.equal(h.observer.observed, 0);
    assert.deepEqual(calls, []);
  } finally {
    h.restore();
  }
});

test("a segment button shared by two groups fails at mount", () => {
  const shared = element({ segment: "matrix" });
  const outer = element({ segmentGroup: "lens" }, [shared]);
  const inner = element({ segmentGroup: "inner" }, [shared]);
  const h = harness({ segments: [shared], groups: [outer, inner] });
  try {
    assert.throws(
      () => mountResearchExplainer(h.root, config()),
      /segment "matrix" sits in 2 groups/,
    );
    assert.equal(shared.listeners.click, undefined);
  } finally {
    h.restore();
  }
});

test("duplicate range names and a stray range element fail, well-shaped parts mount", () => {
  const calls = [];
  const first = element({ range: "radius" });
  const second = element({ range: "radius" });
  const stray = element({ range: "novelty" });
  let h = harness({ ranges: [first, second, stray], rangeInputs: [first, second] });
  try {
    assert.throws(
      () => mountResearchExplainer(h.root, config(calls)),
      /range "novelty" is not a range input, range "radius" appears more than once/,
    );
    assert.equal(first.listeners.input, undefined);
    assert.equal(h.observer.observed, 0);
    assert.deepEqual(calls, []);
  } finally {
    h.restore();
  }

  // The group needs exactly one active button with matching aria-pressed
  // to pass the segment shape check. The active mark sits on a sibling,
  // because a click on the already-active button is a no-op and this
  // test asserts the click on button moves the state.
  const button = element({ segment: "matrix" });
  button.attrs["aria-pressed"] = "false";
  const activeButton = element({ segment: "causal" });
  activeButton.active = true;
  activeButton.attrs["aria-pressed"] = "true";
  // The merged control type check reads tagName and type, so the segment
  // stand-ins carry what a real type="button" button reports.
  for (const segmentButton of [button, activeButton]) {
    segmentButton.tagName = "BUTTON";
    segmentButton.type = "button";
  }
  const group = element({ segmentGroup: "lens" }, [button, activeButton]);
  const input = element({ range: "radius" });
  // The merged range bounds check reads the input type, so the stand-in
  // carries type="range" the way a real range input does.
  input.type = "range";
  h = harness({
    segments: [button, activeButton],
    groups: [group],
    ranges: [input],
    rangeInputs: [input],
  });
  try {
    const handle = mountResearchExplainer(h.root, config(calls));
    button.fire("click");
    input.value = "3";
    input.fire("input");
    assert.deepEqual(handle.getState(), { lens: "matrix", radius: 3 });
    handle.destroy();
  } finally {
    h.restore();
  }
});
