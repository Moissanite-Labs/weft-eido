import assert from "node:assert/strict";
import test from "node:test";
import { mountResearchExplainer } from "../src/research-explainer.js";

// Element stand-ins that keep every registered handler, so a mount that
// fails validation can be checked for handlers left behind.
function element(dataset = {}) {
  const el = {
    dataset,
    listeners: {},
    attrs: {},
    classes: new Set(),
    style: { setProperty: (name, value) => { el.progress = value; } },
    classList: {
      toggle(name, on) { if (on) el.classes.add(name); else el.classes.delete(name); },
      contains: (name) => el.classes.has(name),
    },
    setAttribute(name, value) { el.attrs[name] = value; },
    getAttribute: (name) => el.attrs[name] ?? null,
    addEventListener(type, fn) {
      (el.listeners[type] ??= []).push(fn);
    },
    removeEventListener(type, fn) {
      el.listeners[type] = (el.listeners[type] ?? []).filter((other) => other !== fn);
    },
    fire(type) {
      for (const fn of [...(el.listeners[type] ?? [])]) fn();
    },
  };
  return el;
}

function harness({ controls = true } = {}) {
  const previousWindow = globalThis.window;
  const previousObserver = globalThis.ResizeObserver;
  const observer = { disconnects: 0, observed: 0 };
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
    disconnect() { observer.disconnects += 1; }
  };
  const canvas = {
    clientWidth: 100,
    clientHeight: 50,
    width: 0,
    height: 0,
    getContext: () => ({ setTransform: () => {}, clearRect: () => {} }),
  };
  const unknown = element({ action: "stepp" });
  const known = element({ action: "step" });
  const segA = element({ segment: "matrix" });
  const segB = element({ segment: "causal" });
  // The merged control type check reads tagName and type, so the action
  // and segment stand-ins carry what a real type="button" button reports.
  for (const button of [unknown, known, segA, segB]) {
    button.tagName = "BUTTON";
    button.type = "button";
  }
  segA.classes.add("is-active");
  segA.attrs["aria-pressed"] = "true";
  segB.attrs["aria-pressed"] = "false";
  const group = element({ segmentGroup: "lens" });
  group.querySelectorAll = () => [segA, segB];
  const range = element({ range: "radius" });
  // The merged range bounds check reads the input type, so the stand-in
  // carries type="range" the way a real range input does.
  range.type = "range";
  range.min = "0";
  range.max = "2";
  range.value = "1";
  const output = element({ rangeOutput: "radius" });
  output.textContent = "1";
  const root = {
    querySelector: (selector) => {
      if (selector === "[data-stage]") return canvas;
      if (selector.includes("data-range-output")) return output;
      return null;
    },
    querySelectorAll: (selector) => {
      if (selector === "[data-stage]") return [canvas];
      if (!controls) return [];
      if (selector === "input[data-range]") return [range];
      // Answer any [data-name] or [data-name="value"] selector — the
      // mount reads controls and writes outputs/KPIs through
      // interpolated selectors like [data-range-output="radius"] — by
      // matching the stand-ins' dataset keys.
      const match = selector.match(/^\[data-([a-z-]+)(?:="([^"]*)")?\]$/);
      if (match) {
        const key = match[1].replace(/-([a-z])/g, (_, letter) => letter.toUpperCase());
        return [unknown, known, segA, segB, group, range, output].filter((el) => {
          const value = el.dataset[key];
          if (value === undefined) return false;
          return match[2] === undefined || value === match[2];
        });
      }
      return [];
    },
  };
  return {
    root, unknown, known, segA, segB, range, output, observer,
    restore() {
      if (previousWindow === undefined) delete globalThis.window;
      else globalThis.window = previousWindow;
      if (previousObserver === undefined) delete globalThis.ResizeObserver;
      else globalThis.ResizeObserver = previousObserver;
    },
  };
}

const wired = {
  actions: { step: (state) => ({ ...state, steps: state.steps + 1 }) },
  segment: (state, name, value) => ({ ...state, [name]: value }),
  range: (state, name, value) => ({ ...state, [name]: value }),
};

test("an unknown action throws at mount, names it, and registers nothing", () => {
  const h = harness();
  try {
    let renders = 0;
    assert.throws(
      () => mountResearchExplainer(h.root, {
        initialState: { steps: 0 },
        ...wired,
        render: () => { renders += 1; },
      }),
      /no function handler: action "stepp"$/,
    );
    assert.equal(h.known.listeners.click?.length ?? 0, 0);
    assert.equal(h.segB.listeners.click?.length ?? 0, 0);
    assert.equal(h.range.listeners.input?.length ?? 0, 0);
    assert.equal(h.observer.observed, 0);
    assert.equal(renders, 0);
  } finally {
    h.restore();
  }
});

test("segment and range controls with no handler throw together, by name", () => {
  const h = harness();
  try {
    assert.throws(
      () => mountResearchExplainer(h.root, {
        initialState: { steps: 0, lens: "matrix", radius: 1 },
        actions: { stepp: (state) => state, step: (state) => state },
        render: () => {},
      }),
      /no function handler: segment group "lens", range "radius"$/,
    );
    assert.equal(h.known.listeners.click?.length ?? 0, 0);
    assert.equal(h.segA.classes.has("is-active"), true);
    assert.equal(h.segB.attrs["aria-pressed"], "false");
    assert.equal(h.output.textContent, "1");
  } finally {
    h.restore();
  }
});

test("handlers that are not functions throw at mount, not on first use", () => {
  const h = harness();
  try {
    assert.throws(
      () => mountResearchExplainer(h.root, {
        initialState: {},
        actions: { stepp: "x", step: "x" },
        segment: "x",
        range: "x",
        render: () => {},
      }),
      /action "stepp", action "step", segment group "lens", range "radius"$/,
    );
  } finally {
    h.restore();
  }
});

test("wired controls work as before, and no controls need no handlers", () => {
  const h = harness();
  try {
    const handle = mountResearchExplainer(h.root, {
      initialState: { steps: 0, lens: "matrix", radius: 1 },
      actions: { stepp: (state) => state, ...wired.actions },
      segment: wired.segment,
      range: wired.range,
      render: () => {},
    });
    h.known.fire("click");
    h.segB.fire("click");
    h.range.value = "1.5";
    h.range.fire("input");
    assert.deepEqual(handle.getState(), { steps: 1, lens: "causal", radius: 1.5 });
    assert.equal(h.segB.classes.has("is-active"), true);
    assert.equal(h.output.textContent, "1.5");
    handle.destroy();
  } finally {
    h.restore();
  }

  const bare = harness({ controls: false });
  try {
    let renders = 0;
    const handle = mountResearchExplainer(bare.root, {
      initialState: { steps: 0 },
      render: () => { renders += 1; },
    });
    assert.equal(renders, 1);
    handle.destroy();
  } finally {
    bare.restore();
  }
});
