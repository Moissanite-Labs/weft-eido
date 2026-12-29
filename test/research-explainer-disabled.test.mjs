import assert from "node:assert/strict";
import test from "node:test";
import { mountResearchExplainer } from "../src/research-explainer.js";

// Element stand-ins that keep every registered handler. A browser blocks
// a real click on a disabled control, but not on one marked
// aria-disabled, and a dispatched event reaches the listener either way.
// Firing the handler here covers both paths.
function element(dataset = {}, options = {}) {
  const el = {
    dataset,
    tagName: options.tag ?? "BUTTON",
    type: options.type ?? "button",
    disabled: options.disabled ?? false,
    value: options.value ?? "1",
    min: "0",
    max: "10",
    textContent: "start",
    listeners: {},
    attrs: { ...(options.attrs ?? {}) },
    active: false,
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
    fire(type, event) {
      for (const fn of [...(el.listeners[type] ?? [])]) fn(event);
    },
    querySelectorAll: (selector) => options.children?.[selector] ?? [],
  };
  return el;
}

function harness({ actions = [], groups = [], ranges = [], outputs = {} } = {}) {
  const previousWindow = globalThis.window;
  const previousObserver = globalThis.ResizeObserver;
  globalThis.window = {
    devicePixelRatio: 1,
    matchMedia: () => ({ matches: true }),
    addEventListener: () => {},
    removeEventListener: () => {},
    requestAnimationFrame: () => 1,
    cancelAnimationFrame: () => {},
  };
  globalThis.ResizeObserver = class {
    observe() {}
    disconnect() {}
  };
  const stage = {
    clientWidth: 100,
    clientHeight: 50,
    width: 0,
    height: 0,
    getContext: () => ({ setTransform: () => {}, clearRect: () => {} }),
  };
  const root = {
    querySelector: (selector) =>
      selector === "[data-stage]" ? stage : (outputs[selector] ?? null),
    querySelectorAll: (selector) => {
      if (selector === "[data-action]") return actions;
      if (selector === "[data-segment-group]") return groups;
      if (selector === "input[data-range]") return ranges;
      return [];
    },
  };
  return {
    root,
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

function group(buttons) {
  return element(
    { segmentGroup: "lens" },
    { tag: "DIV", type: "", children: { "button[data-segment]": buttons } },
  );
}

test("a disabled or aria-disabled action button rests and stops the default", () => {
  const calls = [];
  const marked = element({ action: "step" }, { attrs: { "aria-disabled": "true" } });
  const disabled = element({ action: "step" }, { disabled: true });
  const h = harness({ actions: [marked, disabled] });
  try {
    const handle = mountResearchExplainer(h.root, config(calls));
    calls.length = 0;
    let prevented = 0;
    const event = { preventDefault: () => { prevented += 1; } };
    marked.fire("click", event);
    disabled.fire("click", event);
    assert.equal(prevented, 2);
    assert.deepEqual(calls, []);
    handle.destroy();
  } finally {
    h.restore();
  }
});

test("a disabled or aria-disabled segment button keeps its mark and state", () => {
  const calls = [];
  const marked = element({ segment: "causal" }, { attrs: { "aria-disabled": "true" } });
  const disabled = element({ segment: "parametric" }, { disabled: true });
  const h = harness({ groups: [group([marked, disabled])] });
  try {
    const handle = mountResearchExplainer(h.root, config(calls));
    calls.length = 0;
    let prevented = 0;
    const event = { preventDefault: () => { prevented += 1; } };
    marked.fire("click", event);
    disabled.fire("click", event);
    assert.equal(prevented, 2);
    assert.deepEqual(calls, []);
    assert.equal(marked.active, false);
    assert.equal(disabled.active, false);
    assert.equal(marked.attrs["aria-pressed"], undefined);
    assert.deepEqual(handle.getState(), {});
    handle.destroy();
  } finally {
    h.restore();
  }
});

test("a disabled or aria-disabled range input rests, output keeps the last value", () => {
  const calls = [];
  const output = element({}, { tag: "OUTPUT", type: "" });
  const marked = element(
    { range: "radius" },
    { tag: "INPUT", type: "range", value: "2", attrs: { "aria-disabled": "true" } },
  );
  const h = harness({
    ranges: [marked],
    outputs: { '[data-range-output="radius"]': output },
  });
  try {
    const handle = mountResearchExplainer(h.root, config(calls));
    // Mount sync still shows the starting value.
    assert.equal(output.textContent, "2");
    calls.length = 0;
    marked.value = "7";
    marked.fire("input");
    assert.deepEqual(calls, []);
    assert.equal(output.textContent, "2");
    assert.deepEqual(handle.getState(), {});
    marked.disabled = true;
    marked.attrs["aria-disabled"] = "false";
    marked.fire("input");
    assert.deepEqual(calls, []);
    handle.destroy();
  } finally {
    h.restore();
  }
});

test("a control enabled after mount works, and aria-disabled false works", () => {
  const calls = [];
  const action = element({ action: "step" }, { disabled: true });
  const button = element({ segment: "matrix" }, { attrs: { "aria-disabled": "true" } });
  const open = element({ action: "step" }, { attrs: { "aria-disabled": "false" } });
  const h = harness({ actions: [action, open], groups: [group([button])] });
  try {
    const handle = mountResearchExplainer(h.root, config(calls));
    calls.length = 0;
    const event = { preventDefault: () => {} };
    action.fire("click", event);
    button.fire("click", event);
    assert.deepEqual(calls, []);
    action.disabled = false;
    button.attrs["aria-disabled"] = "false";
    action.fire("click", event);
    button.fire("click", event);
    open.fire("click", event);
    assert.deepEqual(calls, [
      "action", "render",
      ["lens", "matrix"], "render",
      "action", "render",
    ]);
    assert.equal(button.active, true);
    handle.destroy();
  } finally {
    h.restore();
  }
});
