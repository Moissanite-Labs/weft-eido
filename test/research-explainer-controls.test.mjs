import assert from "node:assert/strict";
import test from "node:test";
import { mountResearchExplainer } from "../src/research-explainer.js";

// Element stand-ins that count writes, so a guard that stops rewriting the
// same state can be told apart from one that writes it again.
function element(dataset = {}) {
  let text = "";
  const el = {
    dataset,
    listeners: {},
    attrs: {},
    classes: new Set(),
    textWrites: 0,
    classWrites: 0,
    attrWrites: 0,
    classList: {
      toggle(name, on) {
        el.classWrites += 1;
        if (on) el.classes.add(name);
        else el.classes.delete(name);
      },
      contains: (name) => el.classes.has(name),
    },
    setAttribute(name, value) {
      el.attrWrites += 1;
      el.attrs[name] = value;
    },
    getAttribute: (name) => (name in el.attrs ? el.attrs[name] : null),
    addEventListener: (type, fn) => { el.listeners[type] = fn; },
    removeEventListener: () => {},
    style: {
      props: {},
      writes: 0,
      setProperty(name, value) {
        this.writes += 1;
        this.props[name] = value;
      },
      getPropertyValue(name) {
        return this.props[name] ?? "";
      },
    },
  };
  Object.defineProperty(el, "textContent", {
    get: () => text,
    set: (value) => { el.textWrites += 1; text = value; },
  });
  return el;
}

function mount(config) {
  const previousWindow = globalThis.window;
  globalThis.window = {
    devicePixelRatio: 1,
    matchMedia: () => ({ matches: true }),
    addEventListener: () => {},
    removeEventListener: () => {},
  };
  const canvas = {
    clientWidth: 100,
    clientHeight: 50,
    width: 0,
    height: 0,
    getContext: () => ({ setTransform: () => {}, clearRect: () => {} }),
  };
  const kpis = [element(), element()];
  for (const kpi of kpis) kpi.textContent = "0";
  const segments = ["matrix", "parametric", "causal"].map((value) => element({ segment: value }));
  segments[0].classes.add("is-active");
  segments[0].attrs["aria-pressed"] = "true";
  segments[1].attrs["aria-pressed"] = "false";
  segments[2].attrs["aria-pressed"] = "false";
  const group = { dataset: { segmentGroup: "lens" }, querySelectorAll: () => segments };
  const outputs = [element(), element()];
  const range = element({ range: "radius" });
  Object.assign(range, { min: "0", max: "2", value: "1" });
  const root = {
    querySelector: (selector) => (selector === "[data-stage]" ? canvas : null),
    querySelectorAll: (selector) => {
      if (selector === "[data-segment-group]") return [group];
      if (selector.startsWith("input")) return [range];
      if (selector.includes("data-kpi")) return kpis;
      if (selector.includes("data-range-output")) return outputs;
      return [];
    },
  };
  try {
    const handle = mountResearchExplainer(root, config);
    return {
      handle,
      kpis,
      segments,
      outputs,
      range,
      restore() {
        if (previousWindow === undefined) delete globalThis.window;
        else globalThis.window = previousWindow;
      },
    };
  } catch (error) {
    if (previousWindow === undefined) delete globalThis.window;
    else globalThis.window = previousWindow;
    throw error;
  }
}

test("KPI render updates every target for a name and writes only on a change", () => {
  let commits = "0";
  const mounted = mount({
    initialState: {},
    kpis: () => ({ commits }),
    render: () => {},
  });
  try {
    // Both targets took the starting value, so neither was written at mount.
    assert.deepEqual(mounted.kpis.map((kpi) => kpi.textWrites), [1, 1]);
    mounted.handle.render();
    mounted.handle.render();
    assert.deepEqual(mounted.kpis.map((kpi) => kpi.textWrites), [1, 1]);
    commits = "1";
    mounted.handle.render();
    assert.deepEqual(mounted.kpis.map((kpi) => kpi.textContent), ["1", "1"]);
    assert.deepEqual(mounted.kpis.map((kpi) => kpi.textWrites), [2, 2]);
  } finally {
    mounted.restore();
  }
});

test("a repeat segment press rests and a switch writes only changed buttons", () => {
  let segmentCalls = 0;
  let renders = 0;
  const mounted = mount({
    initialState: { lens: "matrix" },
    segment: (state, group, value) => {
      segmentCalls += 1;
      return { ...state, lens: value };
    },
    render: () => { renders += 1; },
  });
  try {
    const writes = () => mounted.segments.map((button) => [button.classWrites, button.attrWrites]);
    mounted.segments[0].listeners.click();
    assert.equal(segmentCalls, 0);
    assert.equal(renders, 1);
    assert.deepEqual(writes(), [[0, 0], [0, 0], [0, 0]]);
    mounted.segments[2].listeners.click();
    assert.equal(segmentCalls, 1);
    assert.equal(renders, 2);
    assert.equal(mounted.handle.getState().lens, "causal");
    // The middle button kept its state and took no writes.
    assert.deepEqual(writes(), [[1, 1], [0, 0], [1, 1]]);
    assert.equal(mounted.segments[2].getAttribute("aria-pressed"), "true");
    // An active button with a wrong aria-pressed still repairs on press.
    mounted.segments[2].attrs["aria-pressed"] = "false";
    mounted.segments[2].listeners.click();
    assert.equal(segmentCalls, 2);
    assert.equal(mounted.segments[2].getAttribute("aria-pressed"), "true");
  } finally {
    mounted.restore();
  }
});

test("range sync updates every output and writes only on a change", () => {
  let renders = 0;
  const mounted = mount({
    initialState: {},
    range: (state) => state,
    render: () => { renders += 1; },
  });
  try {
    assert.deepEqual(mounted.outputs.map((output) => output.textContent), ["1", "1"]);
    assert.deepEqual(mounted.outputs.map((output) => output.textWrites), [1, 1]);
    assert.equal(mounted.range.style.writes, 1);
    assert.equal(mounted.range.style.props["--progress"], "50.0%");
    mounted.range.listeners.input();
    mounted.range.listeners.input();
    assert.deepEqual(mounted.outputs.map((output) => output.textWrites), [1, 1]);
    assert.equal(mounted.range.style.writes, 1);
    mounted.range.value = "1.5";
    mounted.range.listeners.input();
    assert.deepEqual(mounted.outputs.map((output) => output.textContent), ["1.5", "1.5"]);
    assert.deepEqual(mounted.outputs.map((output) => output.textWrites), [2, 2]);
    assert.equal(mounted.range.style.props["--progress"], "75.0%");
    assert.equal(renders, 4);
  } finally {
    mounted.restore();
  }
});
