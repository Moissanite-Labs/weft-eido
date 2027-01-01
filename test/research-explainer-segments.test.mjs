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

function segmentButton(value, { active = false, pressed } = {}) {
  const button = element({ segment: value });
  // The merged control type check reads tagName and type, so the stand-in
  // carries what a real type="button" button reports.
  button.tagName = "BUTTON";
  button.type = "button";
  button.active = active;
  button.attrs["aria-pressed"] = pressed ?? (active ? "true" : "false");
  return button;
}

function group(name, buttons) {
  return element({ segmentGroup: name }, buttons);
}

function harness({ groups = [], actions = [] } = {}) {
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
  const canvas = {
    clientWidth: 100,
    clientHeight: 50,
    width: 0,
    height: 0,
    getContext: () => ({ setTransform: () => {}, clearRect: () => {} }),
  };
  const root = {
    querySelector: (selector) => (selector === "[data-stage]" ? canvas : null),
    querySelectorAll: (selector) => {
      if (selector === "[data-stage]") return [canvas];
      if (selector === "[data-segment-group]") return groups;
      if (selector === "[data-action]") return actions;
      return [];
    },
  };
  return {
    root,
    observer,
    restore() {
      if (previousWindow === undefined) delete globalThis.window;
      else globalThis.window = previousWindow;
      if (previousObserver === undefined) delete globalThis.ResizeObserver;
      else globalThis.ResizeObserver = previousObserver;
    },
  };
}

test("misshapen segment groups throw together at mount and register nothing", () => {
  const empty = group("lens", []);
  const repeated = group("mode", [
    segmentButton("matrix", { active: true }),
    segmentButton("matrix"),
    segmentButton("causal"),
  ]);
  const secondMode = group("mode", [
    segmentButton("on", { active: true }),
    segmentButton("off"),
  ]);
  const action = element({ action: "step" });
  // The merged control type check reads tagName and type, so the action
  // stand-in carries what a real type="button" button reports; the shape
  // error this test expects still fires first among the group checks.
  action.tagName = "BUTTON";
  action.type = "button";
  const h = harness({ groups: [empty, repeated, secondMode], actions: [action] });
  try {
    let renders = 0;
    assert.throws(
      () => mountResearchExplainer(h.root, {
        initialState: { lens: "matrix" },
        actions: { step: (state) => state },
        segment: (state) => state,
        render: () => { renders += 1; },
      }),
      /segment groups are misshapen: segment group "lens" has no buttons, segment group "mode" repeats value "matrix", segment group "mode" appears more than once$/,
    );
    assert.equal(action.listeners.click?.length ?? 0, 0);
    assert.equal(h.observer.observed, 0);
    assert.equal(renders, 0);
  } finally {
    h.restore();
  }
});

test("a group with zero or two active buttons, or aria-pressed out of step, fails at mount", () => {
  const cases = [
    {
      buttons: [segmentButton("matrix"), segmentButton("causal")],
      pattern: /segment group "lens" starts with 0 active buttons$/,
    },
    {
      buttons: [
        segmentButton("matrix", { active: true }),
        segmentButton("causal", { active: true }),
      ],
      pattern: /segment group "lens" starts with 2 active buttons$/,
    },
    {
      buttons: [
        segmentButton("matrix", { active: true, pressed: "false" }),
        segmentButton("causal"),
      ],
      pattern: /segment group "lens" has aria-pressed out of step with the active button$/,
    },
  ];
  for (const { buttons, pattern } of cases) {
    const h = harness({ groups: [group("lens", buttons)] });
    try {
      assert.throws(
        () => mountResearchExplainer(h.root, {
          initialState: { lens: "matrix" },
          segment: (state) => state,
          render: () => {},
        }),
        pattern,
      );
      for (const button of buttons) {
        assert.equal(button.listeners.click?.length ?? 0, 0);
      }
    } finally {
      h.restore();
    }
  }
});

test("well-shaped groups mount, and a click moves the active mark and aria-pressed", () => {
  const matrix = segmentButton("matrix", { active: true });
  const causal = segmentButton("causal");
  const on = segmentButton("on", { active: true });
  const off = segmentButton("off");
  const h = harness({
    groups: [group("lens", [matrix, causal]), group("trail", [on, off])],
  });
  try {
    const calls = [];
    const handle = mountResearchExplainer(h.root, {
      initialState: { lens: "matrix", trail: "on" },
      segment: (state, name, value) => {
        calls.push([name, value]);
        return { ...state, [name]: value };
      },
      render: () => {},
    });
    // Mount feeds each group's active button through config.segment before
    // the first render, in DOM order, so those calls come first.
    assert.deepEqual(calls, [["lens", "matrix"], ["trail", "on"]]);
    causal.fire("click");
    assert.deepEqual(calls, [["lens", "matrix"], ["trail", "on"], ["lens", "causal"]]);
    assert.equal(handle.getState().lens, "causal");
    assert.equal(matrix.active, false);
    assert.equal(matrix.attrs["aria-pressed"], "false");
    assert.equal(causal.active, true);
    assert.equal(causal.attrs["aria-pressed"], "true");
    assert.equal(on.active, true);
    assert.equal(off.active, false);
    handle.destroy();
  } finally {
    h.restore();
  }
});

test("a root with no segment groups needs no segment function", () => {
  const h = harness();
  try {
    const handle = mountResearchExplainer(h.root, {
      initialState: {},
      render: () => {},
    });
    handle.render();
    handle.destroy();
  } finally {
    h.restore();
  }
});
