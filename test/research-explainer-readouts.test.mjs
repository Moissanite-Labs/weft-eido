import assert from "node:assert/strict";
import test from "node:test";
import { mountResearchExplainer } from "../src/research-explainer.js";

// Element stand-ins. The root answers every selector the merged mount
// reads — [data-stage] as a list, input[data-range] for ranges, and the
// bare [data-kpi] / [data-range-output] lists the readout writes filter
// by dataset — so a duplicate readout that updates here updates because
// the mount writes every match, and a name carrying a quote never has to
// be built into a selector.
function element(dataset = {}, options = {}) {
  const el = {
    dataset,
    tagName: options.tag ?? "SPAN",
    type: options.type ?? "",
    value: options.value ?? "1",
    min: "0",
    max: "10",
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

function harness({ ranges = [], kpiTargets = [], rangeTargets = [] } = {}) {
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
      if (selector === "input[data-range]" || selector === "[data-range]") return ranges;
      if (selector === "[data-kpi]") return kpiTargets;
      if (selector === "[data-range-output]") return rangeTargets;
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

function config(overrides = {}) {
  return {
    initialState: {},
    actions: {},
    range: (state, name, value) => ({ ...state, [name]: value }),
    kpis: () => ({}),
    render: () => {},
    ...overrides,
  };
}

test("every data-kpi target with the name updates on render", () => {
  const first = element({ kpi: "core" }, { text: "0.000" });
  const second = element({ kpi: "core" }, { text: "summary: 0.000" });
  const other = element({ kpi: "commits" }, { text: "0" });
  const h = harness({ kpiTargets: [first, second, other] });
  try {
    mountResearchExplainer(h.root, config({ kpis: () => ({ core: "9", commits: "3" }) }));
    assert.equal(first.textContent, "9");
    assert.equal(second.textContent, "9");
    assert.equal(other.textContent, "3");
  } finally {
    h.restore();
  }
});

test("every data-range-output with the name syncs at mount and on input", () => {
  const input = element({ range: "radius" }, { tag: "INPUT", type: "range", value: "1" });
  const first = element({ rangeOutput: "radius" }, { tag: "OUTPUT", text: "start" });
  const second = element({ rangeOutput: "radius" }, { tag: "OUTPUT", text: "start" });
  const other = element({ rangeOutput: "novelty" }, { tag: "OUTPUT", text: "start" });
  const h = harness({ ranges: [input], rangeTargets: [first, second, other] });
  try {
    mountResearchExplainer(h.root, config());
    assert.equal(first.textContent, "1");
    assert.equal(second.textContent, "1");
    assert.equal(other.textContent, "start");
    input.value = "7";
    input.fire("input");
    assert.equal(first.textContent, "7");
    assert.equal(second.textContent, "7");
    assert.equal(other.textContent, "start");
  } finally {
    h.restore();
  }
});

test("readout names carrying a quote still match their targets", () => {
  const input = element({ range: 'ra"dius' }, { tag: "INPUT", type: "range", value: "2" });
  const output = element({ rangeOutput: 'ra"dius' }, { tag: "OUTPUT", text: "start" });
  const kpi = element({ kpi: 'co"re' }, { text: "start" });
  const h = harness({ ranges: [input], kpiTargets: [kpi], rangeTargets: [output] });
  try {
    mountResearchExplainer(h.root, config({ kpis: () => ({ 'co"re': "9" }) }));
    assert.equal(kpi.textContent, "9");
    assert.equal(output.textContent, "2");
  } finally {
    h.restore();
  }
});

test("single and unmatched readouts behave as before", () => {
  const input = element({ range: "radius" }, { tag: "INPUT", type: "range", value: "4" });
  const lone = element({ rangeOutput: "novelty" }, { tag: "OUTPUT", text: "start" });
  const kpi = element({ kpi: "core" }, { text: "start" });
  const h = harness({ ranges: [input], kpiTargets: [kpi], rangeTargets: [lone] });
  try {
    const handle = mountResearchExplainer(
      h.root,
      config({ kpis: () => ({ core: "9", missing: "1" }) }),
    );
    assert.equal(kpi.textContent, "9");
    assert.equal(lone.textContent, "start");
    input.value = "6";
    input.fire("input");
    assert.equal(handle.getState().radius, 6);
    assert.equal(lone.textContent, "start");
  } finally {
    h.restore();
  }
});
