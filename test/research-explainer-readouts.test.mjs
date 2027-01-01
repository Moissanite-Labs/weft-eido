import assert from "node:assert/strict";
import test from "node:test";
import { mountResearchExplainer } from "../src/research-explainer.js";

// Element stand-ins that keep every registered handler, so a mount that
// fails validation can be checked for handlers left behind.
function element(dataset = {}) {
  const el = {
    dataset,
    textContent: "start",
    listeners: {},
    style: { setProperty: (name, value) => { el.progress = value; } },
    classList: { toggle: () => {}, contains: () => false },
    setAttribute: () => {},
    getAttribute: () => null,
    addEventListener(type, fn) {
      (el.listeners[type] ??= []).push(fn);
    },
    removeEventListener(type, fn) {
      el.listeners[type] = (el.listeners[type] ?? []).filter((other) => other !== fn);
    },
    fire(type) {
      for (const fn of [...(el.listeners[type] ?? [])]) fn();
    },
    querySelectorAll: () => [],
  };
  return el;
}

function harness({ targets = [], outputs = [], ranges = [], actions = [] } = {}) {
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
    // The merged mount reads the stage through querySelectorAll and
    // checks every control name and part, so the stand-in answers each
    // selector from the same element lists. A range input answers both
    // "input[data-range]" and "[data-range]" so the parts check sees it
    // as a wired range input.
    querySelectorAll: (selector) => {
      if (selector === "[data-stage]") return [canvas];
      if (selector === "[data-kpi]") return targets;
      if (selector === "[data-range-output]") return outputs;
      if (selector === "input[data-range]" || selector === "[data-range]") return ranges;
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

test("unmatched readouts throw together at mount and register nothing", () => {
  const target = element({ kpi: "accepted" });
  const output = element({ rangeOutput: "radius" });
  const button = element({ action: "step" });
  button.tagName = "BUTTON";
  button.type = "button";
  const h = harness({ targets: [target], outputs: [output], actions: [button] });
  try {
    let renders = 0;
    assert.throws(
      () => mountResearchExplainer(h.root, {
        initialState: { steps: 0 },
        actions: { step: (state) => state },
        kpis: () => ({ acceptd: 5 }),
        render: () => { renders += 1; },
      }),
      /readouts do not match: kpi "acceptd" has no target, kpi target "accepted" has no value, range output "radius" has no input$/,
    );
    assert.equal(button.listeners.click?.length ?? 0, 0);
    assert.equal(h.observer.observed, 0);
    assert.equal(renders, 0);
    assert.equal(target.textContent, "start");
    assert.equal(output.textContent, "start");
  } finally {
    h.restore();
  }
});

test("a KPI key that appears or drops in a later state fails at that render", () => {
  const target = element({ kpi: "accepted" });
  const h = harness({ targets: [target] });
  try {
    let mode = "matched";
    const handle = mountResearchExplainer(h.root, {
      initialState: {},
      kpis: () => {
        if (mode === "extra") return { accepted: 1, core: 2 };
        if (mode === "dropped") return {};
        return { accepted: 1 };
      },
      render: () => {},
    });
    assert.equal(target.textContent, "1");
    mode = "extra";
    assert.throws(() => handle.render(), /kpi "core" has no target$/);
    mode = "dropped";
    assert.throws(() => handle.render(), /kpi target "accepted" has no value$/);
    mode = "matched";
    handle.render();
    assert.equal(target.textContent, "1");
    handle.destroy();
  } finally {
    h.restore();
  }
});

test("matched readouts update as before, quote names included", () => {
  const target = element({ kpi: 'a"b' });
  const output = element({ rangeOutput: "radius" });
  const range = element({ range: "radius" });
  range.type = "range";
  range.min = "0";
  range.max = "2";
  range.value = "1.5";
  const h = harness({ targets: [target], outputs: [output], ranges: [range] });
  try {
    const handle = mountResearchExplainer(h.root, {
      initialState: { radius: 1.5 },
      kpis: (state) => ({ 'a"b': state.radius }),
      range: (state, name, value) => ({ ...state, [name]: value }),
      render: () => {},
    });
    assert.equal(target.textContent, "1.5");
    assert.equal(output.textContent, "1.5");
    range.value = "0.5";
    range.fire("input");
    assert.equal(target.textContent, "0.5");
    assert.equal(output.textContent, "0.5");
    handle.destroy();
  } finally {
    h.restore();
  }
});

test("a root with no readouts needs no kpis function", () => {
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
