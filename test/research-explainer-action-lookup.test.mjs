import assert from "node:assert/strict";
import test from "node:test";
import { mountResearchExplainer } from "../src/research-explainer.js";

// Element stand-ins that keep every registered handler, so a button that
// wires nothing can be told from a button that wires a built-in member.
function element(dataset = {}) {
  const el = {
    dataset,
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
    fire(type) {
      for (const fn of [...(el.listeners[type] ?? [])]) fn();
    },
    querySelectorAll: () => [],
  };
  return el;
}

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

function rig(actionName, actions) {
  const canvas = {
    clientWidth: 100,
    clientHeight: 50,
    width: 0,
    height: 0,
    getContext: () => ({ setTransform: () => {}, clearRect: () => {} }),
  };
  const button = element({ action: actionName });
  // The control-type check reads the tag and type, so the stand-in
  // answers them the way the shipped page's button does.
  button.tagName = "BUTTON";
  button.type = "button";
  // The merged mount reads the stage through querySelectorAll and checks
  // a dataset name off every control, so the stand-ins answer those
  // selectors. The unwired check reads action names through the same
  // lookup that stops before Object.prototype, so a name with no host
  // function behind it fails the mount before anything is registered.
  const root = {
    querySelectorAll: (selector) => {
      if (selector === "[data-stage]") return [canvas];
      if (selector === "[data-action]") return [button];
      return [];
    },
  };
  let renders = 0;
  const start = () =>
    mountResearchExplainer(root, {
      initialState: { steps: 0 },
      actions,
      render: () => {
        renders += 1;
      },
    });
  return { button, start, renders: () => renders };
}

test("a name found only on Object.prototype counts as missing and wires nothing", () => {
  for (const name of ["constructor", "toString", "hasOwnProperty", "valueOf", "isPrototypeOf", "__proto__"]) {
    const { button, start } = rig(name, {});
    assert.throws(() => start(), new RegExp(`no function handler: action "${name}"`), name);
    assert.equal(button.listeners.click?.length ?? 0, 0, name);
  }
});

test("an action the host defines under a prototype name still runs", () => {
  for (const name of ["constructor", "toString", "__proto__"]) {
    const actions = { [name]: (state) => ({ steps: state.steps + 1 }) };
    const { button, start } = rig(name, actions);
    const handle = start();
    assert.equal(button.listeners.click?.length ?? 0, 1, name);
    button.fire("click");
    assert.deepEqual(handle.getState(), { steps: 1 }, name);
  }
});

test("an action inherited from a host prototype still runs", () => {
  const shared = {
    step: (state) => ({ steps: state.steps + 1 }),
    toString: (state) => ({ steps: state.steps + 10 }),
  };
  for (const [name, steps] of [
    ["step", 1],
    ["toString", 10],
  ]) {
    const { button, start } = rig(name, Object.create(shared));
    const handle = start();
    assert.equal(button.listeners.click?.length ?? 0, 1, name);
    button.fire("click");
    assert.deepEqual(handle.getState(), { steps }, name);
  }
});

test("a normal action runs and an unknown name fails the mount like any gap", () => {
  const known = rig("step", { step: (state) => ({ steps: state.steps + 1 }) });
  const handle = known.start();
  known.button.fire("click");
  assert.deepEqual(handle.getState(), { steps: 1 });
  assert.equal(known.renders(), 2);

  const unknown = rig("unknown", {});
  assert.throws(() => unknown.start(), /no function handler: action "unknown"/);
  assert.equal(unknown.button.listeners.click?.length ?? 0, 0);

  const noActions = rig("step", undefined);
  assert.throws(() => noActions.start(), /no function handler: action "step"/);
  assert.equal(noActions.button.listeners.click?.length ?? 0, 0);
});
