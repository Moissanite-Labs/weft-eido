import assert from "node:assert/strict";
import test from "node:test";
import { mountResearchExplainer } from "../src/research-explainer.js";

// Element stand-ins over mutable page lists, so a test can add, remove, and
// rename controls after mount the way a host page would.
function element(dataset = {}, options = {}) {
  const el = {
    dataset,
    tagName: options.tag ?? "SPAN",
    type: options.type ?? "",
    value: options.value ?? "1",
    min: options.min ?? "0",
    max: options.max ?? "10",
    textContent: options.text ?? "start",
    listeners: {},
    classes: new Set(options.classes ?? []),
    attrs: { ...(options.attrs ?? {}) },
    style: {
      props: {},
      setProperty(name, value) {
        el.style.props[name] = value;
      },
    },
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
    fire(type) {
      for (const fn of [...(el.listeners[type] ?? [])]) fn({ preventDefault() {} });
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

function harness() {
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
  const page = { actions: [], groups: [], ranges: [], outputs: [], kpis: [] };
  // The shared config below returns a "count" KPI on every render, and the
  // merged mount fails a KPI name with no target, so the page starts with
  // one; a test that adds a second "count" target later still sees both
  // update, which is the duplicate-readout behavior under test there.
  page.kpis.push(element({ kpi: "count" }));
  // The root answers every selector the merged mount and the refresh read:
  // [data-stage] as a list, the control lists, and the interpolated
  // [data-range-output="name"] / [data-kpi="name"] selectors the sync and
  // render writes use, matched by dataset name.
  const root = {
    querySelectorAll: (selector) => {
      if (selector === "[data-stage]") return [stage];
      if (selector === "[data-action]") return page.actions;
      if (selector === "[data-segment-group]") return page.groups;
      if (selector === "[data-segment]") {
        return page.groups.flatMap((group) => group.querySelectorAll("button[data-segment]"));
      }
      if (selector === "input[data-range]" || selector === "[data-range]") return page.ranges;
      if (selector === "[data-range-output]") return page.outputs;
      if (selector === "[data-kpi]") return page.kpis;
      const outputName = /^\[data-range-output="([^"]*)"\]$/.exec(selector);
      if (outputName) {
        return page.outputs.filter((el) => el.dataset.rangeOutput === outputName[1]);
      }
      const kpiName = /^\[data-kpi="([^"]*)"\]$/.exec(selector);
      if (kpiName) {
        return page.kpis.filter((el) => el.dataset.kpi === kpiName[1]);
      }
      return [];
    },
  };
  return {
    root,
    page,
    restore() {
      globalThis.window = previousWindow;
      globalThis.ResizeObserver = previousObserver;
    },
  };
}

function group(name, buttons) {
  const el = element({ segmentGroup: name }, { tag: "DIV" });
  el.buttons = buttons;
  el.querySelectorAll = (selector) => (selector === "button[data-segment]" ? el.buttons : []);
  return el;
}

function config(calls) {
  return {
    initialState: { count: 0, lens: "a", radius: 1 },
    actions: {
      step: (state) => {
        calls.push("action:step");
        return { ...state, count: state.count + 1 };
      },
      reset: (state) => {
        calls.push("action:reset");
        return { ...state, count: 0 };
      },
    },
    segment: (state, name, value) => {
      calls.push(`segment:${name}:${value}`);
      return { ...state, [name]: value };
    },
    range: (state, name, value) => {
      calls.push(`range:${name}:${value}`);
      return { ...state, [name]: value };
    },
    kpis: (state) => ({ count: state.count }),
    render: () => {},
  };
}

test("refresh wires controls added after mount, once, and new controls feed the state", () => {
  const h = harness();
  try {
    const calls = [];
    const segA = element(
      { segment: "a" },
      { tag: "BUTTON", type: "button", classes: ["is-active"], attrs: { "aria-pressed": "true" } },
    );
    const lens = group("lens", [segA]);
    h.page.groups.push(lens);
    const handle = mountResearchExplainer(h.root, config(calls));
    // The merged mount feeds the active button and any range through the
    // config functions before the first render; the calls under test start
    // after that mount feeding.
    calls.length = 0;

    const action = element({ action: "step" }, { tag: "BUTTON", type: "button" });
    const segB = element({ segment: "b" }, { tag: "BUTTON", type: "button", classes: ["is-active"] });
    const novelty = element(
      { range: "novelty" },
      { tag: "INPUT", type: "range", value: "5", min: "0", max: "10" },
    );
    h.page.actions.push(action);
    lens.buttons.push(segB);
    h.page.ranges.push(novelty);

    action.fire("click");
    assert.deepEqual(calls, []);

    handle.refresh();
    assert.deepEqual(calls, ["segment:lens:b", "range:novelty:5"]);
    assert.equal(handle.getState().lens, "b");
    assert.equal(handle.getState().novelty, 5);
    assert.equal(segA.classes.has("is-active"), false);
    assert.equal(segB.classes.has("is-active"), true);
    assert.equal(segA.attrs["aria-pressed"], "false");

    handle.refresh();
    action.fire("click");
    segA.fire("click");
    novelty.value = "7";
    novelty.fire("input");
    assert.deepEqual(calls, [
      "segment:lens:b",
      "range:novelty:5",
      "action:step",
      "segment:lens:a",
      "range:novelty:7",
    ]);
    assert.equal(handle.getState().count, 1);
  } finally {
    h.restore();
  }
});

test("refresh unwires removed controls and rewires them when they return", () => {
  const h = harness();
  try {
    const calls = [];
    const action = element({ action: "step" }, { tag: "BUTTON", type: "button" });
    const radius = element(
      { range: "radius" },
      { tag: "INPUT", type: "range", value: "1", min: "0", max: "10" },
    );
    h.page.actions.push(action);
    h.page.ranges.push(radius);
    const handle = mountResearchExplainer(h.root, config(calls));
    calls.length = 0;

    h.page.actions = [];
    h.page.ranges = [];
    handle.refresh();
    action.fire("click");
    radius.value = "9";
    radius.fire("input");
    assert.deepEqual(calls, []);
    assert.equal(handle.getState().count, 0);

    h.page.actions.push(action);
    h.page.ranges.push(radius);
    handle.refresh();
    assert.deepEqual(calls, ["range:radius:9"]);
    action.fire("click");
    assert.deepEqual(calls, ["range:radius:9", "action:step"]);
    assert.equal(handle.getState().count, 1);
  } finally {
    h.restore();
  }
});

test("refresh rewires a renamed control under its new name", () => {
  const h = harness();
  try {
    const calls = [];
    const action = element({ action: "step" }, { tag: "BUTTON", type: "button" });
    const radius = element(
      { range: "radius" },
      { tag: "INPUT", type: "range", value: "3", min: "0", max: "10" },
    );
    h.page.actions.push(action);
    h.page.ranges.push(radius);
    const handle = mountResearchExplainer(h.root, config(calls));
    // The merged mount feeds the range's starting value into the state;
    // the refresh under test must leave that entry alone.
    const radiusAfterMount = handle.getState().radius;
    calls.length = 0;

    action.dataset.action = "reset";
    radius.dataset.range = "novelty";
    handle.refresh();
    assert.deepEqual(calls, ["range:novelty:3"]);
    action.fire("click");
    radius.value = "4";
    radius.fire("input");
    assert.deepEqual(calls, ["range:novelty:3", "action:reset", "range:novelty:4"]);
    assert.equal(handle.getState().radius, radiusAfterMount);
    assert.equal(handle.getState().novelty, 4);
  } finally {
    h.restore();
  }
});

test("refresh syncs an output added later and a code-set value, without feeding existing controls", () => {
  const h = harness();
  try {
    const calls = [];
    const radius = element(
      { range: "radius" },
      { tag: "INPUT", type: "range", value: "1", min: "0", max: "10" },
    );
    h.page.ranges.push(radius);
    const handle = mountResearchExplainer(h.root, config(calls));
    calls.length = 0;

    const output = element({ rangeOutput: "radius" }, { tag: "OUTPUT" });
    const kpi = element({ kpi: "count" });
    h.page.outputs.push(output);
    h.page.kpis.push(kpi);
    radius.value = "9";
    handle.refresh();
    assert.equal(output.textContent, "9");
    assert.equal(radius.style.props["--progress"], "90.0%");
    assert.equal(kpi.textContent, "0");
    assert.deepEqual(calls, []);
    assert.equal(handle.getState().radius, 1);

    radius.value = "4";
    radius.fire("input");
    assert.equal(output.textContent, "4");
    assert.equal(handle.getState().radius, 4);

    handle.destroy();
    const late = element({ action: "step" }, { tag: "BUTTON", type: "button" });
    h.page.actions.push(late);
    handle.refresh();
    late.fire("click");
    assert.deepEqual(calls, ["range:radius:4"]);
  } finally {
    h.restore();
  }
});
