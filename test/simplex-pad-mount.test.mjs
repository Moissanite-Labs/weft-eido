import assert from "node:assert/strict";
import test from "node:test";
import { mountSimplexPad } from "../src/simplex-pad.js";

function element(name) {
  return {
    name,
    attrs: {},
    children: [],
    style: {},
    listeners: {},
    textContent: "",
    parent: null,
    setAttribute(k, v) { this.attrs[k] = String(v); },
    appendChild(c) { this.children.push(c); c.parent = this; return c; },
    addEventListener(t, f) { (this.listeners[t] ??= []).push(f); },
    getBoundingClientRect() { return { left: 0, top: 0, width: 220, height: 220 }; },
    setPointerCapture() {},
    remove() {
      if (this.parent) this.parent.children = this.parent.children.filter((c) => c !== this);
      this.parent = null;
    },
  };
}

function mount(box, calls) {
  globalThis.document = { createElementNS: (ns, name) => element(name) };
  return mountSimplexPad(box, {
    labels: ["a", "b", "c"],
    weights: [1, 0, 0],
    onChange: (w) => calls.push(w),
  });
}

test("destroy removes the pad and a second destroy is safe", () => {
  const box = element("div");
  const pad = mount(box, []);
  assert.equal(box.children.length, 1);
  pad.destroy();
  assert.equal(box.children.length, 0);
  pad.destroy();
  assert.equal(box.children.length, 0);
});

test("set rests after destroy and get still answers", () => {
  const box = element("div");
  const calls = [];
  const pad = mount(box, calls);
  pad.set([0, 1, 0]);
  assert.equal(calls.length, 1);
  pad.destroy();
  pad.set([0, 0, 1]);
  assert.deepEqual(pad.get(), [0, 1, 0]);
  assert.equal(calls.length, 1);
});

test("pointer and keyboard handlers do nothing after destroy", () => {
  const box = element("div");
  const calls = [];
  const pad = mount(box, calls);
  const svg = box.children[0];
  pad.destroy();
  svg.listeners.pointerdown[0]({ clientX: 110, clientY: 100, pointerId: 1 });
  svg.listeners.keydown[0]({ key: "ArrowRight", preventDefault() {} });
  assert.deepEqual(pad.get(), [1, 0, 0]);
  assert.equal(calls.length, 0);
});

test("mounting again after destroy works and the old destroy spares the new pad", () => {
  const box = element("div");
  const first = mount(box, []);
  first.destroy();
  const calls = [];
  const second = mount(box, calls);
  assert.equal(box.children.length, 1);
  first.destroy();
  assert.equal(box.children.length, 1);
  second.set([0, 0, 1]);
  assert.deepEqual(second.get(), [0, 0, 1]);
  assert.equal(calls.length, 1);
});
