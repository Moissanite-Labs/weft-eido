import assert from "node:assert/strict";
import test from "node:test";
import { mountSimplexPad } from "../src/simplex-pad.js";

function makeEl() {
  return {
    attrs: {},
    style: {},
    children: [],
    handlers: {},
    textContent: "",
    setAttribute(k, v) { this.attrs[k] = String(v); },
    appendChild(c) { this.children.push(c); return c; },
    addEventListener(t, fn) { this.handlers[t] = fn; },
    getBoundingClientRect() { return { left: 0, top: 0, width: 220, height: 220 }; },
    setPointerCapture() {},
  };
}

function mount(onChange) {
  globalThis.document = { createElementNS: () => makeEl() };
  const host = makeEl();
  const pad = mountSimplexPad(host, { labels: ["calm", "sharp", "airy"], weights: [1, 0, 0], onChange });
  return { pad, svg: host.children[0] };
}

test("a throwing onChange does not make set() throw after the weights apply", () => {
  let calls = 0;
  const { pad, svg } = mount(() => { calls++; throw new Error("host boom"); });
  pad.set([0, 1, 0]);
  assert.deepEqual(pad.get(), [0, 1, 0]);
  assert.equal(svg.attrs["aria-valuetext"], "calm 0%, sharp 100%, airy 0%");
  assert.equal(calls, 1);
  pad.set([0, 0, 1]);
  assert.deepEqual(pad.get(), [0, 0, 1]);
  assert.equal(calls, 2);
});

test("pointer handlers do not throw and a drag keeps moving", () => {
  let calls = 0;
  const { pad, svg } = mount(() => { calls++; throw new Error("host boom"); });
  svg.handlers.pointerdown({ clientX: 110, clientY: 18, pointerId: 1 });
  assert.deepEqual(pad.get(), [1, 0, 0]);
  svg.handlers.pointermove({ clientX: 16, clientY: 186 });
  assert.deepEqual(pad.get(), [0, 1, 0]);
  svg.handlers.pointermove({ clientX: 204, clientY: 186 });
  assert.deepEqual(pad.get(), [0, 0, 1]);
  svg.handlers.pointerup({});
  assert.equal(calls, 3);
});

test("the keyboard handler does not throw and later keys keep moving the point", () => {
  let calls = 0;
  const { pad, svg } = mount(() => { calls++; throw new Error("host boom"); });
  let prevented = 0;
  const key = (k) => svg.handlers.keydown({ key: k, preventDefault: () => { prevented++; } });
  key("ArrowDown");
  const first = pad.get();
  assert.ok(first[0] < 1 && first[1] > 0);
  key("ArrowDown");
  const second = pad.get();
  assert.ok(second[0] < first[0]);
  assert.equal(prevented, 2);
  assert.equal(calls, 2);
});

test("a working onChange receives a copy, and no onChange still sets", () => {
  const seen = [];
  const { pad } = mount((w) => { seen.push([...w]); w[0] = 99; });
  pad.set([0.5, 0.25, 0.25]);
  assert.deepEqual(seen, [[0.5, 0.25, 0.25]]);
  assert.deepEqual(pad.get(), [0.5, 0.25, 0.25]);
  const bare = mount(undefined);
  bare.pad.set([0, 1, 0]);
  assert.deepEqual(bare.pad.get(), [0, 1, 0]);
});
