import assert from "node:assert/strict";
import test from "node:test";
import { mountResearchExplainer } from "../src/research-explainer.js";

// Element stand-ins. The active segment button carries the is-active class,
// the way the shipped page marks it.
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
    classes: new Set(options.classes ?? []),
    attrs: {},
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
    toggle(name, on) {
      if (on) el.classes.add(name);
      else el.classes.delete(name);
    },
    contains: (name) => el.classes.has(name),
  };
  return el;
}

function segmentGroup(name, values, active) {
  const buttons = values.map((value) => {
    const button = element(
      { segment: value },
      { tag: "BUTTON", type: "button", classes: value === active ? ["is-active"] : [] },
    );
    // The merged shape check reads aria-pressed with getAttribute and
    // expects it to agree with the is-active mark.
    button.attrs["aria-pressed"] = value === active ? "true" : "false";
    return button;
  });
  const group = element({ segmentGroup: name }, { tag: "DIV" });
  group.querySelectorAll = (selector) => (selector === "button[data-segment]" ? buttons : []);
  return { group, buttons };
}

function harness({ ranges = [], outputs = [], actions = [], groups = [] } = {}) {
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
      if (selector === "[data-stage]") return [stage];
      if (selector === "input[data-range]" || selector === "[data-range]") return ranges;
      if (selector === "[data-action]") return actions;
      if (selector === "[data-segment-group]") return groups;
      if (selector === "[data-segment]") {
        return groups.flatMap((group) => group.querySelectorAll("button[data-segment]"));
      }
      if (selector === "[data-range-output]") return outputs;
      // Range output writes use an interpolated selector; answer it by
      // dataset name so every matching readout updates.
      const outputName = /^\[data-range-output="([^"]*)"\]$/.exec(selector);
      if (outputName) {
        return outputs.filter((output) => output.dataset.rangeOutput === outputName[1]);
      }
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
    initialState: { radius: 1.2, novelty: 0.35, lens: "matrix" },
    actions: { go: (state) => state },
    segment: (state, group, value) => ({ ...state, [group]: value }),
    range: (state, name, value) => ({ ...state, [name]: value }),
    kpis: () => ({}),
    render: () => {},
    ...overrides,
  };
}

test("range values on the page feed the state at mount, before the first render", () => {
  const radius = element(
    { range: "radius" },
    { tag: "INPUT", type: "range", value: "2", min: "0.25", max: "2.5", step: "0.05" },
  );
  const novelty = element(
    { range: "novelty" },
    { tag: "INPUT", type: "range", value: "0.8", min: "0", max: "1", step: "0.05" },
  );
  const output = element({ rangeOutput: "radius" }, { tag: "OUTPUT", text: "2.00" });
  const h = harness({ ranges: [radius, novelty], outputs: [output] });
  const calls = [];
  const renders = [];
  try {
    const handle = mountResearchExplainer(
      h.root,
      config({
        range: (state, name, value) => {
          calls.push([name, value]);
          return { ...state, [name]: value };
        },
        render: (ctx, state) => renders.push({ ...state }),
      }),
    );
    assert.deepEqual(calls, [
      ["radius", 2],
      ["novelty", 0.8],
    ]);
    assert.equal(handle.getState().radius, 2);
    assert.equal(handle.getState().novelty, 0.8);
    assert.equal(renders[0].radius, 2);
    assert.equal(renders[0].novelty, 0.8);
    assert.equal(output.textContent, "2");
  } finally {
    h.restore();
  }
});

test("the active segment button feeds the state at mount, inactive buttons do not", () => {
  const lens = segmentGroup("lens", ["matrix", "parametric", "causal"], "causal");
  // A group with no active button no longer mounts: the merged shape
  // check requires exactly one active button per group, and that case
  // is covered as a mount failure in research-explainer-segments.test.mjs.
  const h = harness({ groups: [lens.group] });
  const calls = [];
  const renders = [];
  try {
    const handle = mountResearchExplainer(
      h.root,
      config({
        segment: (state, group, value) => {
          calls.push([group, value]);
          return { ...state, [group]: value };
        },
        render: (ctx, state) => renders.push({ ...state }),
      }),
    );
    assert.deepEqual(calls, [["lens", "causal"]]);
    assert.equal(handle.getState().lens, "causal");
    assert.equal(renders[0].lens, "causal");
  } finally {
    h.restore();
  }
});

test("controls that already match the state mount with the same values, once each", () => {
  const radius = element(
    { range: "radius" },
    { tag: "INPUT", type: "range", value: "1.2", min: "0.25", max: "2.5", step: "0.05" },
  );
  const lens = segmentGroup("lens", ["matrix", "parametric", "causal"], "matrix");
  const h = harness({ ranges: [radius], groups: [lens.group] });
  const calls = [];
  try {
    const handle = mountResearchExplainer(
      h.root,
      config({
        segment: (state, group, value) => {
          calls.push(["segment", group, value]);
          return { ...state, [group]: value };
        },
        range: (state, name, value) => {
          calls.push(["range", name, value]);
          return { ...state, [name]: value };
        },
      }),
    );
    assert.deepEqual(calls, [
      ["segment", "lens", "matrix"],
      ["range", "radius", 1.2],
    ]);
    assert.deepEqual(handle.getState(), { radius: 1.2, novelty: 0.35, lens: "matrix" });
    // A host with no segment or range function no longer mounts clean
    // while those controls are present: the merged unwired check names
    // every gap at mount.
    assert.throws(
      () => mountResearchExplainer(h.root, config({ segment: undefined, range: undefined })),
      /no function handler: segment group "lens", range "radius"/,
    );
  } finally {
    h.restore();
  }
});

test("a range or segment function that throws at mount registers nothing", () => {
  const radius = element(
    { range: "radius" },
    { tag: "INPUT", type: "range", value: "2", min: "0.25", max: "2.5", step: "0.05" },
  );
  const lens = segmentGroup("lens", ["matrix", "causal"], "causal");
  const action = element({ action: "go" }, { tag: "BUTTON", type: "button" });
  const h = harness({ ranges: [radius], groups: [lens.group], actions: [action] });
  let renders = 0;
  try {
    assert.throws(
      () =>
        mountResearchExplainer(
          h.root,
          config({
            range: () => {
              throw new Error("bad range");
            },
            render: () => {
              renders += 1;
            },
          }),
        ),
      /bad range/,
    );
    assert.equal((action.listeners.click ?? []).length, 0);
    assert.equal((radius.listeners.input ?? []).length, 0);
    for (const button of lens.buttons) {
      assert.equal((button.listeners.click ?? []).length, 0);
    }
    assert.equal(h.observed.length, 0);
    assert.equal(renders, 0);
  } finally {
    h.restore();
  }
});
