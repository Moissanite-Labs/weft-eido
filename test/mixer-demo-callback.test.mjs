import assert from "node:assert/strict";
import test from "node:test";

// demos.js imports loom.js, which reads the page at load. Stand in for the
// page before importing either module.
function makeEl(tag = "div") {
  const el = {
    tag, attrs: {}, style: {}, children: [], handlers: {}, textContent: "", className: "", dataset: {},
    setAttribute(k, v) { this.attrs[k] = String(v); if (k === "class") this.className = String(v); },
    getAttribute(k) { return this.attrs[k] ?? null; },
    appendChild(c) { this.children.push(c); return c; },
    append(...kids) { for (const k of kids) this.children.push(typeof k === "string" ? { tag: "#text", textContent: k, children: [] } : k); },
    prepend(...kids) { this.children.unshift(...kids); },
    addEventListener(t, fn) { (this.handlers[t] ??= []).push(fn); },
    removeEventListener() {},
    getBoundingClientRect() { return { left: 0, top: 0, width: 220, height: 220, bottom: 220 }; },
    setPointerCapture() {},
    getContext() { return {}; },
    querySelector(sel) {
      const walk = (n) => { for (const c of n.children ?? []) { if (sel.startsWith(".") ? (c.className ?? "").split(" ").includes(sel.slice(1)) : c.tag === sel) return c; const r = walk(c); if (r) return r; } return null; };
      return walk(this);
    },
    querySelectorAll() { return []; },
    closest() { return null; },
  };
  el.classList = { add() {}, remove() {}, toggle() {}, contains: () => false };
  el.style.setProperty = () => {};
  return el;
}
globalThis.document = {
  documentElement: makeEl("html"), body: makeEl("body"), hidden: false,
  createElement: (t) => makeEl(t), createElementNS: (ns, t) => makeEl(t),
  querySelectorAll: () => [], querySelector: () => null, getElementById: () => null,
  addEventListener() {},
};
const storage = () => { const m = new Map(); return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k) }; };
globalThis.window = {
  matchMedia: () => ({ matches: false, addEventListener() {} }),
  localStorage: storage(), sessionStorage: storage(),
  innerWidth: 1000, innerHeight: 800, devicePixelRatio: 1, scrollX: 0, scrollY: 0,
  addEventListener() {},
};
globalThis.getComputedStyle = () => ({ getPropertyValue: () => "" });
globalThis.requestAnimationFrame = () => 1;
globalThis.cancelAnimationFrame = () => {};

const { mountMixerDemo } = await import("../site/assets/demos.js");
const { setHue } = await import("../site/assets/loom.js");

const readout = (host) => host.children.at(-1).children[1].children[1].textContent;

test("a throwing onChange does not strand the mount half done", () => {
  let calls = 0;
  const host = makeEl();
  const pad = mountMixerDemo(host, { showPresets: true, onChange: () => { calls++; throw new Error("mixer boom"); } });
  assert.equal(calls, 1);
  assert.equal(host.children.length, 2);
  assert.equal(host.children[0].className, "controls");
  assert.deepEqual(pad.get(), [0.5, 0.25, 0.25]);
  assert.match(readout(host), /calm 0\.50/);
});

test("later moves and preset buttons keep working", () => {
  let calls = 0;
  const host = makeEl();
  const pad = mountMixerDemo(host, { showPresets: true, onChange: () => { calls++; throw new Error("mixer boom"); } });
  pad.set([0, 1, 0]);
  assert.deepEqual(pad.get(), [0, 1, 0]);
  assert.match(readout(host), /sharp 1\.00/);
  const buttons = host.children[0].children;
  buttons[2].handlers.click[0]();
  assert.deepEqual(pad.get(), [0, 0, 1]);
  assert.match(readout(host), /airy 1\.00/);
  assert.equal(calls, 3);
});

test("a palette change repaints and calls onChange again", () => {
  let calls = 0;
  const host = makeEl();
  mountMixerDemo(host, { onChange: () => { calls++; throw new Error("mixer boom"); } });
  assert.equal(calls, 1);
  setHue(120);
  assert.ok(calls >= 2, `expected a repaint call, got ${calls}`);
  assert.match(readout(host), /weights/);
});

test("a working onChange receives the weights and vector, and none still mounts", () => {
  const seen = [];
  const host = makeEl();
  const pad = mountMixerDemo(host, { onChange: (w, v) => seen.push([[...w], v]) });
  pad.set([1, 0, 0]);
  assert.deepEqual(seen.at(-1)[0], [1, 0, 0]);
  assert.equal(seen.at(-1)[1].rounding, 0.85);
  const bare = makeEl();
  const barePad = mountMixerDemo(bare, {});
  barePad.set([0, 1, 0]);
  assert.deepEqual(barePad.get(), [0, 1, 0]);
});
