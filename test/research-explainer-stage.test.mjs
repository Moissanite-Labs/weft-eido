import assert from "node:assert/strict";
import test from "node:test";
import { mountResearchExplainer } from "../src/research-explainer.js";

// Element stand-ins with a swappable stage, so a test can replace or remove
// the canvas after mount the way a host page would.
function stage(name, options = {}) {
  const el = {
    name,
    clientWidth: options.width ?? 100,
    clientHeight: options.height ?? 50,
    width: 0,
    height: 0,
    clears: 0,
    contextCalls: 0,
  };
  el.ctx = {
    setTransform() {},
    clearRect() {
      el.clears += 1;
    },
  };
  el.getContext = () => {
    el.contextCalls += 1;
    return options.noContext ? null : el.ctx;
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
  const watched = [];
  globalThis.ResizeObserver = class {
    observe(el) {
      watched.push(`observe:${el.name}`);
    }
    unobserve(el) {
      watched.push(`unobserve:${el.name}`);
    }
    disconnect() {
      watched.push("disconnect");
    }
  };
  // The stage list answers [data-stage] the way the merged mount and the
  // per-render lookup read it; the KPI target carries its dataset name and
  // answers the interpolated [data-kpi="name"] write selector.
  const page = {
    stage: stage("old"),
    kpi: { dataset: { kpi: "n" }, textContent: "start" },
  };
  const root = {
    querySelectorAll: (selector) => {
      if (selector === "[data-stage]") return page.stage ? [page.stage] : [];
      if (selector === "[data-kpi]") return [page.kpi];
      const kpiName = /^\[data-kpi="([^"]*)"\]$/.exec(selector);
      if (kpiName) return page.kpi.dataset.kpi === kpiName[1] ? [page.kpi] : [];
      return [];
    },
  };
  const drawn = [];
  const handle = mountResearchExplainer(root, {
    initialState: { n: 1 },
    render: (ctx) => drawn.push(ctx),
    kpis: (state) => ({ n: state.n }),
  });
  const restore = () => {
    handle.destroy();
    globalThis.window = previousWindow;
    globalThis.ResizeObserver = previousObserver;
  };
  return { page, handle, watched, drawn, restore };
}

test("a stage swapped after mount is sized and drawn, the old one rests", () => {
  const { page, handle, drawn, restore } = harness();
  try {
    const old = page.stage;
    assert.equal(old.clears, 1);
    page.stage = stage("new", { width: 200, height: 80 });
    handle.render();
    assert.equal(page.stage.clears, 1);
    assert.equal(page.stage.width, 200);
    assert.equal(page.stage.height, 80);
    assert.equal(old.clears, 1);
    assert.equal(drawn.at(-1), page.stage.ctx);
    assert.equal(page.kpi.textContent, "1");
  } finally {
    restore();
  }
});

test("the resize observer follows the stage and same-canvas renders take no new context", () => {
  const { page, handle, watched, restore } = harness();
  try {
    handle.render();
    assert.deepEqual(watched, ["observe:old"]);
    assert.equal(page.stage.contextCalls, 1);
    page.stage = stage("new");
    handle.render();
    assert.deepEqual(watched, ["observe:old", "unobserve:old", "observe:new"]);
    handle.render();
    assert.equal(page.stage.contextCalls, 1);
    assert.equal(watched.length, 3);
  } finally {
    restore();
  }
});

test("a removed stage fails the render, draws nothing, and a stage put back recovers", () => {
  const { page, handle, restore } = harness();
  try {
    const old = page.stage;
    page.stage = null;
    assert.throws(() => handle.render(), /needs a \[data-stage\] canvas/);
    assert.equal(old.clears, 1);
    page.stage = stage("back");
    handle.render();
    assert.equal(page.stage.clears, 1);
    assert.equal(old.clears, 1);
  } finally {
    restore();
  }
});

test("a swapped stage with no 2D context fails the render and draws nothing", () => {
  const { page, handle, watched, restore } = harness();
  try {
    const old = page.stage;
    page.stage = stage("bad", { noContext: true });
    assert.throws(() => handle.render(), /could not acquire a 2D canvas context/);
    assert.equal(old.clears, 1);
    assert.deepEqual(watched, ["observe:old"]);
    page.stage = stage("good");
    handle.render();
    assert.equal(page.stage.clears, 1);
    assert.deepEqual(watched, ["observe:old", "unobserve:old", "observe:good"]);
  } finally {
    restore();
  }
});
