import assert from "node:assert/strict";
import test from "node:test";
import { mountResearchExplainer } from "../src/research-explainer.js";

// Element stand-ins that keep every registered handler. A browser blocks
// a real click on a disabled control, but not on one marked
// aria-disabled, and a dispatched event reaches the listener either way.
// Firing the handler here covers both paths. The stand-ins answer the
// selectors the merged mount reads: [data-stage] as a list, segment
// groups with exactly one active button whose aria-pressed agrees,
// input[data-range] for ranges, and interpolated [data-range-output="name"]
// selectors for the output writes.
function element(dataset = {}, options = {}) {
  const el = {
    dataset,
    tagName: options.tag ?? "BUTTON",
    type: options.type ?? "button",
    disabled: options.disabled ?? false,
    value: options.value ?? "1",
    min: options.min ?? "0",
    max: options.max ?? "10",
    textContent: options.text ?? "start",
    listeners: {},
    attrs: { ...(options.attrs ?? {}) },
    classes: new Set(options.classes ?? []),
    style: { setProperty: () => {} },
    setAttribute(name, value) {
      el.attrs[name] = value;
    },
    getAttribute(name) {
      return name in el.attrs ? el.attrs[name] : null;
    },
    addEventListener(type, fn) {
      (el.listeners[type] ??= []).push(fn);
    },
    removeEventListener(type, fn) {
      el.listeners[type] = (el.listeners[type] ?? []).filter((other) => other !== fn);
    },
    fire(type, event) {
      for (const fn of [...(el.listeners[type] ?? [])]) fn(event);
    },
    querySelectorAll: () => [],
  };
  el.classList = {
    contains: (name) => el.classes.has(name),
    toggle(name, on) {
      if (on) el.classes.add(name);
      else el.classes.delete(name);
    },
  };
  return el;
}

function harness({ actions = [], groups = [], ranges = [], outputs = [] } = {}) {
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
    querySelectorAll: (selector) => {
      if (selector === "[data-stage]") return [stage];
      if (selector === "[data-action]") return actions;
      if (selector === "[data-segment-group]") return groups;
      if (selector === "[data-segment]") {
        return groups.flatMap((group) => group.querySelectorAll("button[data-segment]"));
      }
      if (selector === "input[data-range]" || selector === "[data-range]") return ranges;
      if (selector === "[data-range-output]") return outputs;
      // Output writes use an interpolated selector; answer it by dataset
      // name so the readout the mount syncs is the one under test.
      const outputName = /^\[data-range-output="([^"]*)"\]$/.exec(selector);
      if (outputName) {
        return outputs.filter((output) => output.dataset.rangeOutput === outputName[1]);
      }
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

// The merged shape check wants exactly one active button per group, with
// aria-pressed agreeing, so the group carries an active sibling next to
// the buttons under test.
function group(buttons, activeValue) {
  for (const button of buttons) {
    const active = button.dataset.segment === activeValue;
    if (active) button.classes.add("is-active");
    button.attrs["aria-pressed"] = active ? "true" : "false";
  }
  const el = element({ segmentGroup: "lens" }, { tag: "DIV", type: "" });
  el.querySelectorAll = (selector) => (selector === "button[data-segment]" ? buttons : []);
  return el;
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
  const settled = element({ segment: "matrix" });
  const h = harness({ groups: [group([marked, disabled, settled], "matrix")] });
  try {
    const handle = mountResearchExplainer(h.root, config(calls));
    // The mount feeds the active button through config.segment; the
    // disabled clicks under test must not move that state or any mark.
    const stateAfterMount = handle.getState();
    const marksAfterMount = [marked, disabled, settled].map((button) => ({
      active: button.classList.contains("is-active"),
      pressed: button.getAttribute("aria-pressed"),
    }));
    calls.length = 0;
    let prevented = 0;
    const event = { preventDefault: () => { prevented += 1; } };
    marked.fire("click", event);
    disabled.fire("click", event);
    assert.equal(prevented, 2);
    assert.deepEqual(calls, []);
    assert.deepEqual(
      [marked, disabled, settled].map((button) => ({
        active: button.classList.contains("is-active"),
        pressed: button.getAttribute("aria-pressed"),
      })),
      marksAfterMount,
    );
    assert.deepEqual(handle.getState(), stateAfterMount);
    handle.destroy();
  } finally {
    h.restore();
  }
});

test("a disabled or aria-disabled range input rests, output keeps the last value", () => {
  const calls = [];
  const output = element({ rangeOutput: "radius" }, { tag: "OUTPUT", type: "" });
  const marked = element(
    { range: "radius" },
    { tag: "INPUT", type: "range", value: "2", attrs: { "aria-disabled": "true" } },
  );
  const h = harness({ ranges: [marked], outputs: [output] });
  try {
    const handle = mountResearchExplainer(h.root, config(calls));
    // Mount sync still shows the starting value.
    assert.equal(output.textContent, "2");
    const stateAfterMount = handle.getState();
    calls.length = 0;
    marked.value = "7";
    marked.fire("input");
    assert.deepEqual(calls, []);
    assert.equal(output.textContent, "2");
    assert.deepEqual(handle.getState(), stateAfterMount);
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
  const sibling = element({ segment: "causal" });
  const open = element({ action: "step" }, { attrs: { "aria-disabled": "false" } });
  const h = harness({
    actions: [action, open],
    groups: [group([button, sibling], "causal")],
  });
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
    assert.equal(button.classList.contains("is-active"), true);
    assert.equal(sibling.classList.contains("is-active"), false);
    handle.destroy();
  } finally {
    h.restore();
  }
});
