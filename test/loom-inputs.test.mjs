// The loom's exported inputs: bad values are refused before any state
// changes, instead of being stored and poisoning the palette, the
// medium, or the frame loop.
import { test } from "node:test";
import assert from "node:assert/strict";
import { hueDegrees, driveState, rippleSpec, sceneSpec, listenerSpec } from "../site/assets/loom-inputs.js";

test("a hue is a finite number of degrees, rounded and wrapped", () => {
  assert.equal(hueDegrees(0), 0);
  assert.equal(hueDegrees(370.6), 11);
  assert.equal(hueDegrees(-10), 350);
  assert.equal(hueDegrees(360), 0);
  for (const bad of [NaN, Infinity, -Infinity, "120", true, null, undefined, {}]) {
    assert.throws(() => hueDegrees(bad), TypeError, String(bad));
  }
});

test("drive takes null or at least seven finite amplitudes, and copies them", () => {
  assert.deepEqual(driveState(null), { amps: null, energy: 0 });
  assert.deepEqual(driveState(null, 0.4), { amps: null, energy: 0.4 });
  const amps = [0.9, 0.5, 0.3, 0.2, 0.1, 0.05, 0.02];
  const state = driveState(amps, 0.6);
  assert.deepEqual(state.amps, amps);
  amps[0] = NaN;
  assert.equal(state.amps[0], 0.9, "later caller mutation does not reach the medium");
  assert.equal(driveState([0, 0, 0, 0, 0, 0, 0, 0.1]).amps.length, 8, "extra partials are kept");
  for (const bad of ["abcdefg", 5, {}, [], [0.1], [0, 0, 0, 0, 0, 0, NaN], [0, 0, 0, 0, 0, 0, null], [0, 0, 0, 0, 0, 0, "0.1"]]) {
    assert.throws(() => driveState(bad), TypeError, JSON.stringify(bad));
  }
});

test("drive energy is a finite number, clamped to [0, 1]", () => {
  assert.equal(driveState(null, -1).energy, 0);
  assert.equal(driveState(null, 2).energy, 1);
  for (const bad of [NaN, Infinity, "0.5", true, null]) {
    assert.throws(() => driveState(null, bad), TypeError, String(bad));
    assert.throws(() => driveState([0, 0, 0, 0, 0, 0, 0], bad), TypeError, String(bad));
  }
});

const defaults = { width: 60, speed: 500, slowSpeed: 275 };

test("a ripple keeps the caller's numbers and fills the defaults", () => {
  assert.deepEqual(rippleSpec(10, 20, 1, {}, defaults),
    { x: 10, y: 20, amp: 1, width: 60, speed: 500, front: false, slow: false });
  assert.equal(rippleSpec(10, 20, 0.3, { slow: true }, defaults).speed, 275);
  assert.equal(rippleSpec(10, 20, 0.8, { front: true, width: 90, speed: 700 }, defaults).width, 90);
  assert.equal(rippleSpec(10, 20, -1, {}, defaults).amp, -1, "a negative amplitude is a trough");
  assert.equal(rippleSpec(10, 20, 1, { width: null, speed: null }, defaults).width, 60, "null means default, as before");
});

test("a ripple refuses coordinates, amplitude, and options it cannot draw", () => {
  for (const [x, y] of [[NaN, 0], [0, Infinity], ["10", 0], [null, 0]]) {
    assert.throws(() => rippleSpec(x, y, 1, {}, defaults), TypeError);
  }
  for (const amp of [NaN, Infinity, "1", null]) {
    assert.throws(() => rippleSpec(0, 0, amp, {}, defaults), TypeError, String(amp));
  }
  for (const opts of [null, "x", []]) {
    assert.throws(() => rippleSpec(0, 0, 1, opts, defaults), TypeError, JSON.stringify(opts));
  }
  for (const opts of [{ width: 0 }, { width: -40 }, { width: NaN }, { speed: 0 }, { speed: -500 }, { speed: NaN }, { front: "false" }, { slow: 1 }]) {
    assert.throws(() => rippleSpec(0, 0, 1, opts, defaults), /ripple/, JSON.stringify(opts));
  }
});

test("a scene needs a canvas and a frame function before it registers", () => {
  const canvas = { getContext: () => ({}) };
  const impl = { frame() {} };
  assert.deepEqual(sceneSpec(canvas, impl), { canvas, impl });
  for (const bad of [null, undefined, {}, { getContext: "x" }]) {
    assert.throws(() => sceneSpec(bad, impl), TypeError);
  }
  for (const bad of [null, undefined, {}, { frame: "x" }]) {
    assert.throws(() => sceneSpec(canvas, bad), TypeError);
  }
});

test("a listener is a function, refused at registration otherwise", () => {
  const fn = () => {};
  assert.equal(listenerSpec(fn, "onFrame"), fn);
  for (const bad of [null, undefined, "x", {}]) {
    assert.throws(() => listenerSpec(bad, "onPalette"), TypeError);
  }
});
