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

function mount(actionName, actions) {
  const canvas = {
    clientWidth: 100,
    clientHeight: 50,
    width: 0,
    height: 0,
    getContext: () => ({ setTransform: () => {}, clearRect: () => {} }),
  };
  const button = element({ action: actionName });
  const root = {
    querySelector: (selector) => (selector === "[data-stage]" ? canvas : null),
    querySelectorAll: (selector) => (selector === "[data-action]" ? [button] : []),
  };
  let renders = 0;
  const handle = mountResearchExplainer(root, {
    initialState: { steps: 0 },
    actions,
    render: () => { renders += 1; },
  });
  return { button, handle, renders: () => renders };
}

test("a name found only on Object.prototype wires nothing", () => {
  for (const name of ["constructor", "toString", "hasOwnProperty", "valueOf", "isPrototypeOf", "__proto__"]) {
    const { button, handle, renders } = mount(name, {});
    assert.equal(button.listeners.click?.length ?? 0, 0, name);
    assert.deepEqual(handle.getState(), { steps: 0 }, name);
    assert.equal(renders(), 1, name);
  }
});

test("an action the host defines under a prototype name still runs", () => {
  for (const name of ["constructor", "toString", "__proto__"]) {
    const actions = { [name]: (state) => ({ steps: state.steps + 1 }) };
    const { button, handle } = mount(name, actions);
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
  for (const [name, steps] of [["step", 1], ["toString", 10]]) {
    const { button, handle } = mount(name, Object.create(shared));
    assert.equal(button.listeners.click?.length ?? 0, 1, name);
    button.fire("click");
    assert.deepEqual(handle.getState(), { steps }, name);
  }
});

test("a normal action runs and an unknown name wires nothing", () => {
  const known = mount("step", { step: (state) => ({ steps: state.steps + 1 }) });
  known.button.fire("click");
  assert.deepEqual(known.handle.getState(), { steps: 1 });
  assert.equal(known.renders(), 2);

  const unknown = mount("unknown", {});
  assert.equal(unknown.button.listeners.click?.length ?? 0, 0);
  assert.deepEqual(unknown.handle.getState(), { steps: 0 });

  const noActions = mount("step", undefined);
  assert.equal(noActions.button.listeners.click?.length ?? 0, 0);
});
