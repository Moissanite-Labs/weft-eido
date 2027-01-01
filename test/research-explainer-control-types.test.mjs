import assert from "node:assert/strict";
import test from "node:test";
import { mountResearchExplainer } from "../src/research-explainer.js";

// Element stand-ins that keep every registered handler, so a mount that
// fails validation can be checked for handlers left behind. A button
// with no type attribute reports type "submit" in a browser, so the
// stand-ins carry the type the browser would report.
function element(dataset = {}, options = {}) {
  const el = {
    dataset,
    tagName: options.tag ?? "BUTTON",
    type: options.type ?? "button",
    textContent: "start",
    listeners: {},
    attrs: {},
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

function harness({ actions = [], groups = [] } = {}) {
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
  const stage = {
    clientWidth: 100,
    clientHeight: 50,
    width: 0,
    height: 0,
    getContext: () => ({ setTransform: () => {}, clearRect: () => {} }),
  };
  const segmentButtons = groups.flatMap((group) => group.querySelectorAll("button[data-segment]"));
  const root = {
    querySelector: (selector) => (selector === "[data-stage]" ? stage : null),
    // The merged mount reads the stage through querySelectorAll and
    // checks every control name and part, so the stand-in answers each
    // selector from the same element lists.
    querySelectorAll: (selector) => {
      if (selector === "[data-stage]") return [stage];
      if (selector === "[data-action]") return actions;
      if (selector === "[data-segment-group]") return groups;
      if (selector === "[data-segment]") return segmentButtons;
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
    render: () => { calls.push("render"); },
  };
}

function group(buttons) {
  return element(
    { segmentGroup: "lens" },
    { tag: "DIV", type: "", children: { "button[data-segment]": buttons } },
  );
}

test("action controls that submit, navigate, or are not buttons fail at mount", () => {
  const calls = [];
  const submit = element({ action: "step" }, { type: "submit" });
  const link = element({ action: "reset" }, { tag: "A", type: "" });
  const div = element({ action: "clear" }, { tag: "DIV", type: "" });
  const input = element({ action: "send" }, { tag: "INPUT", type: "submit" });
  const h = harness({ actions: [submit, link, div, input] });
  try {
    assert.throws(
      () => mountResearchExplainer(h.root, config(calls)),
      /action "step" is a button type="submit", needs type="button", action "reset" is an a, needs type="button", action "clear" is a div, needs type="button", action "send" is an input type="submit", needs type="button"/,
    );
    for (const el of [submit, link, div, input]) {
      assert.equal(el.listeners.click, undefined);
    }
    assert.equal(h.observer.observed, 0);
    assert.deepEqual(calls, []);
  } finally {
    h.restore();
  }
});

test("segment buttons that submit or reset fail at mount and register nothing", () => {
  const calls = [];
  const action = element({ action: "step" });
  const submit = element({ segment: "matrix" }, { type: "submit" });
  const reset = element({ segment: "causal" }, { type: "reset" });
  const h = harness({ actions: [action], groups: [group([submit, reset])] });
  try {
    assert.throws(
      () => mountResearchExplainer(h.root, config(calls)),
      /segment "lens\/matrix" is a button type="submit", needs type="button", segment "lens\/causal" is a button type="reset", needs type="button"/,
    );
    assert.equal(action.listeners.click, undefined);
    assert.equal(submit.listeners.click, undefined);
    assert.equal(reset.listeners.click, undefined);
    assert.equal(h.observer.observed, 0);
    assert.deepEqual(calls, []);
  } finally {
    h.restore();
  }
});

test("plain buttons mount, and both click handlers stop the default", () => {
  const calls = [];
  const action = element({ action: "step" });
  const input = element({ action: "step" }, { tag: "INPUT" });
  const button = element({ segment: "matrix" });
  // The merged segment shape check needs exactly one active button with
  // matching aria-pressed per group, so the group carries an active
  // sibling and this button starts inactive with aria-pressed="false".
  button.attrs["aria-pressed"] = "false";
  const active = element({ segment: "causal" });
  active.active = true;
  active.attrs["aria-pressed"] = "true";
  const h = harness({ actions: [action, input], groups: [group([active, button])] });
  try {
    const handle = mountResearchExplainer(h.root, config(calls));
    let prevented = 0;
    const event = { preventDefault: () => { prevented += 1; } };
    action.fire("click", event);
    input.fire("click", event);
    button.fire("click", event);
    assert.equal(prevented, 3);
    assert.deepEqual(handle.getState(), { lens: "matrix" });
    assert.equal(button.active, true);
    handle.destroy();
  } finally {
    h.restore();
  }
});

test("a control changed to submit after mount still cannot submit", () => {
  const action = element({ action: "step" });
  const button = element({ segment: "matrix" });
  // The merged segment shape check needs exactly one active button with
  // matching aria-pressed per group, so the group carries an active
  // sibling and this button starts inactive with aria-pressed="false".
  button.attrs["aria-pressed"] = "false";
  const active = element({ segment: "causal" });
  active.active = true;
  active.attrs["aria-pressed"] = "true";
  const h = harness({ actions: [action], groups: [group([active, button])] });
  try {
    const handle = mountResearchExplainer(h.root, config());
    action.type = "submit";
    button.type = "reset";
    let prevented = 0;
    const event = { preventDefault: () => { prevented += 1; } };
    action.fire("click", event);
    button.fire("click", event);
    assert.equal(prevented, 2);
    handle.destroy();
  } finally {
    h.restore();
  }
});
