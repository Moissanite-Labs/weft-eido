import assert from "node:assert/strict";
import test from "node:test";
import { mountResearchExplainer } from "../src/research-explainer.js";

// Element stand-ins that keep every registered handler, so a handler left
// behind by a duplicate or failed mount can be counted.
function element(dataset = {}) {
  const el = {
    dataset,
    listeners: {},
    classList: { contains: () => false, toggle: () => {} },
    getAttribute: () => null,
    setAttribute: () => {},
    style: { setProperty: () => {}, getPropertyValue: () => "" },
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

function harness() {
  const previousWindow = globalThis.window;
  const previousObserver = globalThis.ResizeObserver;
  const observer = { callback: null, disconnects: 0 };
  globalThis.window = {
    devicePixelRatio: 1,
    matchMedia: () => ({ matches: true }),
    addEventListener: () => {},
    removeEventListener: () => {},
    requestAnimationFrame: () => 1,
    cancelAnimationFrame: () => {},
  };
  globalThis.ResizeObserver = class {
    constructor(callback) {
      observer.callback = callback;
    }
    observe() {}
    disconnect() {
      observer.disconnects += 1;
    }
  };
  const canvas = {
    clientWidth: 100,
    clientHeight: 50,
    width: 0,
    height: 0,
    getContext: () => ({ setTransform: () => {}, clearRect: () => {} }),
  };
  const button = element({ action: "step" });
  // The control-type check reads the tag and type, so the stand-in
  // answers them the way the shipped page's button does.
  button.tagName = "BUTTON";
  button.type = "button";
  const root = {
    querySelector: (selector) => (selector === "[data-stage]" ? canvas : null),
    // The mount reads the stage through querySelectorAll("[data-stage]")
    // and every control through its own selector, so the stand-in answers
    // each one; a root with one stage and one action button has no
    // segment groups, ranges, outputs, or KPI targets.
    querySelectorAll: (selector) => {
      if (selector === "[data-stage]") return [canvas];
      if (selector === "[data-action]") return [button];
      return [];
    },
  };
  return {
    root,
    button,
    canvas,
    observer,
    restore() {
      if (previousWindow === undefined) delete globalThis.window;
      else globalThis.window = previousWindow;
      if (previousObserver === undefined) delete globalThis.ResizeObserver;
      else globalThis.ResizeObserver = previousObserver;
    },
  };
}

test("a second mount on a live root throws and the first mount keeps working", () => {
  const h = harness();
  try {
    let steps = 0;
    const config = {
      initialState: { n: 0 },
      actions: { step: (state) => { steps += 1; return { n: state.n + 1 }; } },
      render: () => {},
    };
    const handle = mountResearchExplainer(h.root, config);
    assert.throws(() => mountResearchExplainer(h.root, config), /already mounted/);
    assert.equal(h.button.listeners.click.length, 1);
    h.button.fire("click");
    assert.equal(steps, 1);
    assert.deepEqual(handle.getState(), { n: 1 });
    handle.destroy();
    const again = mountResearchExplainer(h.root, config);
    h.button.fire("click");
    assert.equal(steps, 2);
    again.destroy();
  } finally {
    h.restore();
  }
});

test("a mount that throws during setup leaves no handlers and frees the root", () => {
  const h = harness();
  try {
    let steps = 0;
    const failing = {
      initialState: {},
      actions: { step: (state) => { steps += 1; return state; } },
      render: () => { throw new Error("boom"); },
    };
    assert.throws(() => mountResearchExplainer(h.root, failing), /boom/);
    assert.equal(h.button.listeners.click.length, 0);
    assert.equal(h.observer.disconnects, 1);
    h.button.fire("click");
    assert.equal(steps, 0);
    const handle = mountResearchExplainer(h.root, { ...failing, render: () => {} });
    h.button.fire("click");
    assert.equal(steps, 1);
    handle.destroy();
  } finally {
    h.restore();
  }
});

test("destroy rests render, is safe to repeat, and keeps getState answering", () => {
  const h = harness();
  try {
    let renders = 0;
    const handle = mountResearchExplainer(h.root, {
      initialState: { n: 3 },
      actions: { step: (state) => state },
      render: () => { renders += 1; },
    });
    assert.equal(renders, 1);
    handle.destroy();
    handle.destroy();
    handle.render();
    h.observer.callback();
    assert.equal(renders, 1);
    assert.equal(h.button.listeners.click.length, 0);
    assert.equal(h.observer.disconnects, 1);
    assert.deepEqual(handle.getState(), { n: 3 });
  } finally {
    h.restore();
  }
});

test("a resize callback renders only when the canvas backing size changed", () => {
  const h = harness();
  try {
    let renders = 0;
    const handle = mountResearchExplainer(h.root, {
      initialState: {},
      // The root carries an action button, so the mount's unwired check
      // needs a function handler for it before the resize behavior is
      // reached.
      actions: { step: (state) => state },
      render: () => { renders += 1; },
    });
    assert.equal(renders, 1);
    h.observer.callback();
    h.observer.callback();
    assert.equal(renders, 1);
    h.canvas.clientWidth = 120;
    h.observer.callback();
    assert.equal(renders, 2);
    h.observer.callback();
    assert.equal(renders, 2);
    handle.destroy();
  } finally {
    h.restore();
  }
});
