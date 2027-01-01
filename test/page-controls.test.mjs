// The research page control checks: bad values are refused before they
// touch state, and one throwing step does not stop the rest.
import { test } from "node:test";
import assert from "node:assert/strict";
import { controlValue, controlStep, choiceValue, runSteps, pressable, writer, easedValue } from "../site/assets/page-controls.js";

test("control values are clamped, and bad values fall back", () => {
  assert.equal(controlValue("1.2", 0.25, 2.5, 1.2), 1.2);
  assert.equal(controlValue(99, 0.25, 2.5, 1.2), 2.5);
  assert.equal(controlValue(-5, 1, 2.8, 2.4), 1);
  for (const bad of [NaN, Infinity, -Infinity, "", "  ", "abc", null, undefined, true, {}, []]) {
    assert.equal(controlValue(bad, 0, 0.3, 0.1), 0.1, String(bad));
  }
  assert.equal(controlValue(NaN, 0, 0.3, 99), 0.3);
  assert.equal(controlStep("7", 6, 9, 9), 7);
  assert.equal(controlStep(99, 6, 9, 9), 9);
  assert.equal(controlStep(NaN, 6, 9, 8), 8);
});

test("a choice outside the list is refused", () => {
  assert.equal(choiceValue("morph", ["morph", "direct"]), "morph");
  assert.equal(choiceValue("bogus", ["morph", "direct"]), null);
  assert.equal(choiceValue(undefined, ["morph"]), null);
  assert.equal(choiceValue("morph", null), null);
});

test("one throwing step does not stop the later steps", () => {
  const ran = [];
  const { results, failures } = runSteps([
    ["first", () => { throw new Error("boom"); }],
    ["second", () => { ran.push("second"); return 2; }],
    ["third", null],
    ["fourth", () => { ran.push("fourth"); return 4; }],
  ]);
  assert.deepEqual(ran, ["second", "fourth"]);
  assert.deepEqual(results, { second: 2, fourth: 4 });
  assert.deepEqual(failures.map((f) => f.name), ["first", "third"]);
});

test("a refused pick leaves aria-pressed as it was", () => {
  const button = (id) => ({
    id,
    attrs: { "aria-pressed": id === "a" ? "true" : "false" },
    handlers: {},
    addEventListener(name, fn) { this.handlers[name] = fn; },
    getAttribute(name) { return name in this.attrs ? this.attrs[name] : null; },
    setAttribute(name, value) { this.attrs[name] = value; },
  });
  const a = button("a"), b = button("b");
  pressable([a, b], (picked) => (picked.id === "b" ? false : undefined));
  b.handlers.click();
  assert.equal(a.attrs["aria-pressed"], "true");
  assert.equal(b.attrs["aria-pressed"], "false");
  pressable([a, b], () => undefined);
  b.handlers.click();
  assert.equal(a.attrs["aria-pressed"], "false");
  assert.equal(b.attrs["aria-pressed"], "true");
});

test("a throttled write is flushed, so the last value lands", () => {
  const el = { textContent: "" };
  let at = 1000, timer = null;
  const write = writer(el, 120, {
    now: () => at,
    setTimeout: (fn, ms) => { timer = { fn, ms }; return 1; },
    clearTimeout: () => { timer = null; },
  });
  write("first", true);
  assert.equal(el.textContent, "first");
  at = 1050;
  write("second");
  assert.equal(el.textContent, "first");
  assert.equal(timer.ms, 70);
  at = 1120;
  timer.fn();
  assert.equal(el.textContent, "second");
  write("third", true);
  assert.equal(el.textContent, "third");
  assert.equal(timer, null);
});

test("the follower refuses a bad frame step instead of poisoning itself", () => {
  assert.equal(easedValue(0, 1, NaN), 0);
  assert.equal(easedValue(0, 1, -1), 0);
  assert.equal(easedValue(0, 1, Infinity), 0);
  assert.equal(easedValue(NaN, 1, 0.016), 1);
  assert.equal(easedValue(0.5, NaN, 0.016), 0.5);
  assert.equal(easedValue(0, 1, 0.016, true), 1);
  const stepped = easedValue(0, 1, 0.016);
  assert.ok(stepped > 0 && stepped < 1);
  assert.equal(easedValue(0.9999999, 1, 0.016), 1);
});
