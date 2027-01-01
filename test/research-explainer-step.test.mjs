import assert from "node:assert/strict";
import test from "node:test";
import { mountResearchExplainer } from "../src/research-explainer.js";

// Element stand-ins. Range values carry the shortest form a browser
// reports, so "1.20" in the page reads back as "1.2" here.
function element(dataset = {}, options = {}) {
  const el = {
    dataset,
    tagName: options.tag ?? "SPAN",
    type: options.type ?? "",
    value: options.value ?? "1",
    min: options.min ?? "0",
    max: options.max ?? "10",
    step: options.step ?? "",
    textContent: options.text ?? "start",
    listeners: {},
    style: { setProperty: () => {} },
    classList: { toggle: () => {} },
    setAttribute: () => {},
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
  return el;
}

function harness({ ranges = [], outputs = [], actions = [] } = {}) {
  const previousWindow = globalThis.window;
  const previousObserver = globalThis.ResizeObserver;
  const observed = [];
  globalThis.window = {
    devicePixelRatio: 1,
    matchMedia: () => ({ matches: true }),
    addEventListener: () => {},
    removeEventListener: () => {},
    requestAnimationFrame: () => 1,
    cancelAnimationFrame: () => {},
  };
  globalThis.ResizeObserver = class {
    observe(el) {
      observed.push(el);
    }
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
    querySelector: (selector) => {
      if (selector === "[data-stage]") return stage;
      return outputs.find((el) => selector === `[data-range-output="${el.dataset.rangeOutput}"]`) ?? null;
    },
    querySelectorAll: (selector) => {
      if (selector === "input[data-range]") return ranges;
      if (selector === "[data-action]") return actions;
      return [];
    },
  };
  return {
    root,
    observed,
    restore() {
      globalThis.window = previousWindow;
      globalThis.ResizeObserver = previousObserver;
    },
  };
}

function config(overrides = {}) {
  return {
    initialState: {},
    actions: { go: (state) => state },
    range: (state, name, value) => ({ ...state, [name]: value }),
    kpis: () => ({}),
    render: () => {},
    ...overrides,
  };
}

function range(name, options) {
  return element({ range: name }, { tag: "INPUT", type: "range", ...options });
}

function output(name, text = "start") {
  return element({ rangeOutput: name }, { tag: "OUTPUT", text });
}

test("range output keeps the precision the step and min imply", () => {
  const radius = range("radius", { value: "1.2", min: "0.25", max: "2.50", step: "0.05" });
  const novelty = range("novelty", { value: "0.4", min: "0.00", max: "1.00", step: "0.05" });
  const radiusOut = output("radius", "1.20");
  const noveltyOut = output("novelty", "0.35");
  const h = harness({ ranges: [radius, novelty], outputs: [radiusOut, noveltyOut] });
  try {
    mountResearchExplainer(h.root, config());
    assert.equal(radiusOut.textContent, "1.20");
    assert.equal(noveltyOut.textContent, "0.40");
    radius.value = "1.3";
    radius.fire("input");
    assert.equal(radiusOut.textContent, "1.30");
    radius.value = "1.35";
    radius.fire("input");
    assert.equal(radiusOut.textContent, "1.35");
  } finally {
    h.restore();
  }
});

test("a bad step fails at mount before anything is registered", () => {
  const inputs = [
    range("zero", { value: "0", min: "0", max: "1", step: "0" }),
    range("negative", { value: "0", min: "0", max: "1", step: "-1" }),
    range("word", { value: "0", min: "0", max: "1", step: "abc" }),
  ];
  const button = element({ action: "go" }, { tag: "BUTTON", type: "button" });
  let renders = 0;
  const h = harness({ ranges: inputs, actions: [button] });
  try {
    assert.throws(
      () => mountResearchExplainer(h.root, config({ render: () => { renders += 1; } })),
      (error) => {
        assert.match(error.message, /range "zero" step "0" is not a positive number/);
        assert.match(error.message, /range "negative" step "-1" is not a positive number/);
        assert.match(error.message, /range "word" step "abc" is not a positive number/);
        return true;
      },
    );
    assert.equal((button.listeners.click ?? []).length, 0);
    for (const input of inputs) assert.equal((input.listeners.input ?? []).length, 0);
    assert.equal(h.observed.length, 0);
    assert.equal(renders, 0);
  } finally {
    h.restore();
  }
});

test("step any keeps the raw value, missing and exponent steps keep their precision", () => {
  const anyInput = range("any", { value: "0.123456", min: "0", max: "1", step: "any" });
  const anyOut = output("any");
  const plain = range("plain", { value: "1.25", min: "0.25", max: "3.25" });
  const plainOut = output("plain");
  const exponent = range("exponent", { value: "0.5", min: "0", max: "1", step: "1e-2" });
  const exponentOut = output("exponent");
  const offset = range("offset", { value: "1.25", min: "0.25", max: "3.25", step: "1" });
  const offsetOut = output("offset");
  const h = harness({
    ranges: [anyInput, plain, exponent, offset],
    outputs: [anyOut, plainOut, exponentOut, offsetOut],
  });
  try {
    mountResearchExplainer(h.root, config());
    assert.equal(anyOut.textContent, "0.123456");
    assert.equal(plainOut.textContent, "1.25");
    assert.equal(exponentOut.textContent, "0.50");
    assert.equal(offsetOut.textContent, "1.25");
  } finally {
    h.restore();
  }
});

test("a step wider than the span fails, a step equal to the span works", () => {
  const wide = range("wide", { value: "0", min: "0", max: "1", step: "5" });
  const h = harness({ ranges: [wide] });
  try {
    assert.throws(
      () => mountResearchExplainer(h.root, config()),
      /range "wide" step 5 is wider than the span from 0 to 1/,
    );
    assert.equal((wide.listeners.input ?? []).length, 0);
  } finally {
    h.restore();
  }
  const equal = range("equal", { value: "1", min: "0", max: "1", step: "1" });
  const equalOut = output("equal");
  const h2 = harness({ ranges: [equal], outputs: [equalOut] });
  try {
    const handle = mountResearchExplainer(h2.root, config());
    assert.equal(equalOut.textContent, "1");
    equal.value = "0";
    equal.fire("input");
    assert.equal(equalOut.textContent, "0");
    assert.equal(handle.getState().equal, 0);
  } finally {
    h2.restore();
  }
});

test("a step equal to a decimal span works, a wider decimal step fails", () => {
  const equal = range("toggle", { value: "0.3", min: "0.1", max: "0.3", step: "0.2" });
  const equalOut = output("toggle");
  const h = harness({ ranges: [equal], outputs: [equalOut] });
  try {
    const handle = mountResearchExplainer(h.root, config());
    assert.equal(equalOut.textContent, "0.3");
    equal.value = "0.1";
    equal.fire("input");
    assert.equal(equalOut.textContent, "0.1");
    assert.equal(handle.getState().toggle, 0.1);
  } finally {
    h.restore();
  }
  const wide = range("wide", { value: "0.1", min: "0.1", max: "0.3", step: "0.21" });
  const h2 = harness({ ranges: [wide] });
  try {
    assert.throws(
      () => mountResearchExplainer(h2.root, config()),
      /range "wide" step 0.21 is wider than the span from 0.1 to 0.3/,
    );
    assert.equal((wide.listeners.input ?? []).length, 0);
  } finally {
    h2.restore();
  }
});
