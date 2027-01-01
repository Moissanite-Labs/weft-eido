import assert from "node:assert/strict";
import test from "node:test";
import { mountResearchExplainer } from "../src/research-explainer.js";

// Element stand-ins that keep every registered handler, so a failed
// mount can be checked for handlers left behind. The root answers the
// name-check selectors from the same element lists the mount wires, and
// the interpolated output/KPI write selectors ([data-range-output="x"],
// [data-kpi="x"]) from the same outputs map querySelector uses.
function element(dataset = {}, options = {}) {
  const el = {
    dataset,
    tagName: options.tag ?? "BUTTON",
    type: options.type ?? "button",
    value: options.value ?? "1",
    min: "0",
    max: "10",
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

function harness({ actions = [], groups = [], ranges = [], outputs = {}, kpiTargets = [] } = {}) {
  const previousWindow = globalThis.window;
  const previousObserver = globalThis.ResizeObserver;
  let observed = 0;
  globalThis.window = {
    devicePixelRatio: 1,
    matchMedia: () => ({ matches: true }),
    addEventListener: () => {},
    removeEventListener: () => {},
    requestAnimationFrame: () => 1,
    cancelAnimationFrame: () => {},
  };
  globalThis.ResizeObserver = class {
    observe() { observed += 1; }
    disconnect() {}
  };
  const stage = {
    clientWidth: 100,
    clientHeight: 50,
    width: 0,
    height: 0,
    getContext: () => ({ setTransform: () => {}, clearRect: () => {} }),
  };
  const segmentButtons = groups.flatMap((g) => g.querySelectorAll("button[data-segment]"));
  const rangeOutputs = Object.values(outputs).filter((el) => el.dataset.rangeOutput !== undefined);
  const root = {
    querySelector: (selector) =>
      selector === "[data-stage]" ? stage : (outputs[selector] ?? null),
    querySelectorAll: (selector) => {
      if (selector === "[data-stage]") return [stage];
      if (selector === "[data-action]") return actions;
      if (selector === "[data-segment-group]") return groups;
      if (selector === "[data-segment]") return segmentButtons;
      if (selector === "input[data-range]" || selector === "[data-range]") return ranges;
      if (selector === "[data-range-output]") return rangeOutputs;
      if (selector === "[data-kpi]") return kpiTargets;
      // Output and KPI writes go through interpolated selectors, so
      // answer those from the same map querySelector reads.
      if (outputs[selector]) return [outputs[selector]];
      return [];
    },
  };
  return {
    root,
    observed: () => observed,
    restore() {
      globalThis.window = previousWindow;
      globalThis.ResizeObserver = previousObserver;
    },
  };
}

function config(calls = []) {
  return {
    initialState: {},
    actions: {
      step: (state) => { calls.push("action"); return state; },
      "move size": (state) => { calls.push("move size"); return state; },
    },
    segment: (state, name, value) => { calls.push([name, value]); return { ...state, [name]: value }; },
    range: (state, name, value) => { calls.push([name, value]); return { ...state, [name]: value }; },
    kpis: () => ({ "move size": "9" }),
    render: () => { calls.push("render"); },
  };
}

function group(name, buttons) {
  return element(
    { segmentGroup: name },
    { tag: "DIV", type: "", children: { "button[data-segment]": buttons } },
  );
}

test("blank and padded action names fail at mount with no handlers left", () => {
  const calls = [];
  const blank = element({ action: "" });
  const padded = element({ action: " step " });
  const h = harness({ actions: [blank, padded] });
  try {
    assert.throws(
      () => mountResearchExplainer(h.root, config(calls)),
      /data-action name is blank; data-action name " step " has leading or trailing space/,
    );
    assert.deepEqual(blank.listeners, {});
    assert.deepEqual(padded.listeners, {});
    assert.equal(h.observed(), 0);
    assert.deepEqual(calls, []);
  } finally {
    h.restore();
  }
});

test("blank and padded segment group and value names fail in one error", () => {
  const calls = [];
  const blankValue = element({ segment: "" });
  const paddedValue = element({ segment: " causal " });
  const h = harness({ groups: [group(" lens ", [blankValue, paddedValue])] });
  try {
    assert.throws(
      () => mountResearchExplainer(h.root, config(calls)),
      (error) => {
        assert.match(error.message, /data-segment-group name " lens " has leading or trailing space/);
        assert.match(error.message, /data-segment name is blank/);
        assert.match(error.message, /data-segment name " causal " has leading or trailing space/);
        return true;
      },
    );
    assert.deepEqual(blankValue.listeners, {});
    assert.deepEqual(paddedValue.listeners, {});
    assert.equal(h.observed(), 0);
    assert.deepEqual(calls, []);
  } finally {
    h.restore();
  }
});

test("blank and padded range, output, and KPI names fail in one error", () => {
  const calls = [];
  const range = element({ range: "" }, { tag: "INPUT", type: "range", value: "7" });
  const output = element({ rangeOutput: " radius " }, { tag: "OUTPUT" });
  const kpi = element({ kpi: "  " }, { tag: "OUTPUT" });
  const h = harness({
    ranges: [range],
    outputs: { '[data-range-output=" radius "]': output },
    kpiTargets: [kpi],
  });
  try {
    assert.throws(
      () => mountResearchExplainer(h.root, config(calls)),
      (error) => {
        assert.match(error.message, /data-range name is blank/);
        assert.match(error.message, /data-range-output name " radius " has leading or trailing space/);
        assert.match(error.message, /data-kpi name is blank/);
        return true;
      },
    );
    assert.deepEqual(range.listeners, {});
    assert.equal(output.textContent, "start");
    assert.equal(kpi.textContent, "start");
    assert.equal(h.observed(), 0);
    assert.deepEqual(calls, []);
  } finally {
    h.restore();
  }
});

test("plain names and names with a space inside still mount and work", () => {
  const calls = [];
  const action = element({ action: "move size" });
  // The group needs exactly one active button with matching aria-pressed
  // to pass the shape check. The active mark sits on a sibling, because
  // a click on the already-active button is a no-op and this test
  // asserts the click on segmentButton fires config.segment.
  const segmentButton = element({ segment: "two words" });
  segmentButton.attrs["aria-pressed"] = "false";
  const activeSegmentButton = element({ segment: "one word" });
  activeSegmentButton.active = true;
  activeSegmentButton.attrs["aria-pressed"] = "true";
  const range = element({ range: "move size" }, { tag: "INPUT", type: "range", value: "7" });
  const output = element({ rangeOutput: "move size" }, { tag: "OUTPUT" });
  const kpi = element({ kpi: "move size" }, { tag: "OUTPUT" });
  const h = harness({
    actions: [action],
    groups: [group("lens", [segmentButton, activeSegmentButton])],
    ranges: [range],
    outputs: {
      '[data-range-output="move size"]': output,
      '[data-kpi="move size"]': kpi,
    },
    kpiTargets: [kpi],
  });
  try {
    const handle = mountResearchExplainer(h.root, config(calls));
    calls.length = 0;
    action.fire("click");
    segmentButton.fire("click");
    range.fire("input");
    assert.deepEqual(calls, [
      "move size", "render",
      ["lens", "two words"], "render",
      ["move size", 7], "render",
    ]);
    assert.equal(output.textContent, "7");
    assert.equal(kpi.textContent, "9");
    handle.destroy();
  } finally {
    h.restore();
  }
});
