import assert from "node:assert/strict";
import test from "node:test";
import { mountResearchExplainer } from "../src/research-explainer.js";

// Element stand-ins that keep every registered handler, so a mount that
// fails validation can be checked for handlers left behind.
function element(dataset = {}, options = {}) {
  const el = {
    dataset,
    textContent: "start",
    listeners: {},
    attrs: {},
    active: false,
    type: options.type ?? "",
    value: options.value ?? "1",
    min: options.min ?? "0",
    max: options.max ?? "10",
    progress: undefined,
    style: {
      setProperty: (name, value) => {
        if (name === "--progress") el.progress = value;
      },
    },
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
    querySelectorAll: (selector) => options.children?.[selector] ?? [],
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

function harness({ actions = [], groups = [], ranges = [], outputs = [] } = {}) {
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
  const stage = canvas();
  const segmentButtons = groups.flatMap((group) => group.querySelectorAll("button[data-segment]"));
  const root = {
    querySelector: (selector) => {
      if (selector === "[data-stage]") return stage;
      const output = outputs.find(
        (el) => selector === `[data-range-output="${el.dataset.rangeOutput}"]`,
      );
      return output ?? null;
    },
    // The merged mount reads the stage through querySelectorAll, checks
    // every control name and part, and writes range outputs through
    // interpolated selectors, so the stand-in answers each one from the
    // same element lists. A range input answers both range selectors so
    // the parts check sees it as a wired range input.
    querySelectorAll: (selector) => {
      if (selector === "[data-stage]") return [stage];
      if (selector === "[data-action]") return actions;
      if (selector === "[data-segment-group]") return groups;
      if (selector === "[data-segment]") return segmentButtons;
      if (selector === "input[data-range]" || selector === "[data-range]") return ranges;
      if (selector === "[data-range-output]") return outputs;
      const outputName = /^\[data-range-output="([^"]*)"\]$/.exec(selector);
      if (outputName) {
        return outputs.filter((output) => output.dataset.rangeOutput === outputName[1]);
      }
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
    actions: { step: (state) => { calls.push("action"); return state; } },
    segment: (state, name, value) => { calls.push([name, value]); return { ...state, [name]: value }; },
    range: (state, name, value) => { calls.push([name, value]); return { ...state, [name]: value }; },
    render: () => { calls.push("render"); },
  };
}

test("a plain range input with no bounds mounts on the browser defaults", () => {
  const calls = [];
  const input = element(
    { range: "radius" },
    { type: "range", value: "50", min: "", max: "" },
  );
  const output = element({ rangeOutput: "radius" });
  const h = harness({ ranges: [input], outputs: [output] });
  try {
    const handle = mountResearchExplainer(h.root, config(calls));
    assert.equal(input.progress, "50.0%");
    assert.equal(output.textContent, "50");
    input.value = "25";
    input.fire("input");
    assert.equal(input.progress, "25.0%");
    assert.deepEqual(handle.getState(), { radius: 25 });
    handle.destroy();
  } finally {
    h.restore();
  }
});

test("a missing or non-numeric bound counts as its browser default", () => {
  const low = element(
    { range: "radius" },
    { type: "range", value: "5", min: "abc", max: "10" },
  );
  const high = element(
    { range: "novelty" },
    { type: "range", value: "75", min: "50", max: "" },
  );
  const h = harness({ ranges: [low, high] });
  try {
    const handle = mountResearchExplainer(h.root, config());
    assert.equal(low.progress, "50.0%");
    assert.equal(high.progress, "50.0%");
    handle.destroy();
  } finally {
    h.restore();
  }
});

test("bounds with min at or above max fail at mount and register nothing", () => {
  const calls = [];
  const action = element({ action: "step" });
  const button = element({ segment: "matrix" });
  const group = element(
    { segmentGroup: "lens" },
    { children: { "button[data-segment]": [button] } },
  );
  const reversed = element(
    { range: "radius" },
    { type: "range", value: "5", min: "10", max: "0" },
  );
  const equal = element(
    { range: "novelty" },
    { type: "range", value: "5", min: "5", max: "5" },
  );
  const h = harness({ actions: [action], groups: [group], ranges: [reversed, equal] });
  try {
    assert.throws(
      () => mountResearchExplainer(h.root, config(calls)),
      /range "radius" has min 10 at or above max 0, range "novelty" has min 5 at or above max 5/,
    );
    assert.equal(action.listeners.click, undefined);
    assert.equal(button.listeners.click, undefined);
    assert.equal(reversed.listeners.input, undefined);
    assert.equal(h.observer.observed, 0);
    assert.deepEqual(calls, []);
  } finally {
    h.restore();
  }
});

test("a data-range input that is not a range input fails at mount", () => {
  const calls = [];
  const text = element({ range: "radius" }, { type: "text", value: "5", min: "", max: "" });
  const number = element(
    { range: "novelty" },
    { type: "number", value: "5", min: "0", max: "10" },
  );
  const h = harness({ ranges: [text, number] });
  try {
    assert.throws(
      () => mountResearchExplainer(h.root, config(calls)),
      /range "radius" is a text input, needs type="range", range "novelty" is a number input, needs type="range"/,
    );
    assert.equal(text.listeners.input, undefined);
    assert.equal(number.listeners.input, undefined);
    assert.equal(h.observer.observed, 0);
    assert.deepEqual(calls, []);
  } finally {
    h.restore();
  }
});
