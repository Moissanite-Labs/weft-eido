import assert from "node:assert/strict";
import test from "node:test";
import { fitCanvasToDisplaySize } from "../src/research-explainer.js";

globalThis.window = { devicePixelRatio: 2 };

test("a normal, zero, or fractional client size fits as before", () => {
  const canvas = { clientWidth: 100, clientHeight: 50, width: 300, height: 150 };
  assert.deepEqual(fitCanvasToDisplaySize(canvas), { width: 200, height: 100, ratio: 2 });
  assert.equal(canvas.width, 200);
  assert.equal(canvas.height, 100);

  const hidden = { clientWidth: 0, clientHeight: 0, width: 300, height: 150 };
  assert.deepEqual(fitCanvasToDisplaySize(hidden), { width: 1, height: 1, ratio: 2 });

  const fractional = { clientWidth: 100.9, clientHeight: 50.9, width: 0, height: 0 };
  assert.deepEqual(fitCanvasToDisplaySize(fractional), { width: 201, height: 101, ratio: 2 });
});

test("a bad client size fails by name and leaves the canvas alone", () => {
  for (const bad of [Number.NaN, Infinity, "100", null, true, -100, undefined]) {
    const canvas = { clientWidth: bad, clientHeight: 50, width: 300, height: 150 };
    assert.throws(() => fitCanvasToDisplaySize(canvas), /canvas\.clientWidth/);
    assert.equal(canvas.width, 300);
    assert.equal(canvas.height, 150);
  }
  const missing = { clientWidth: 100, width: 300, height: 150 };
  assert.throws(() => fitCanvasToDisplaySize(missing), /canvas\.clientHeight/);
  assert.equal(missing.width, 300);
  assert.throws(() => fitCanvasToDisplaySize(null), /canvas must be an object/);
  assert.throws(() => fitCanvasToDisplaySize({}), /canvas\.clientWidth/);
});

test("a client size whose product overflows fails before either axis is assigned", () => {
  const wide = { clientWidth: 1e308, clientHeight: 50, width: 300, height: 150 };
  assert.throws(() => fitCanvasToDisplaySize(wide), /canvas\.clientWidth is too large/);
  assert.equal(wide.width, 300);
  assert.equal(wide.height, 150);

  const tall = { clientWidth: 100, clientHeight: 1e308, width: 300, height: 150 };
  assert.throws(() => fitCanvasToDisplaySize(tall), /canvas\.clientHeight is too large/);
  assert.equal(tall.width, 300);
  assert.equal(tall.height, 150);
});

test("a canvas that caps the assigned size reports the size it holds", () => {
  const canvas = {
    clientWidth: 100000,
    clientHeight: 50,
    _width: 300,
    _height: 150,
    get width() { return this._width; },
    set width(value) { this._width = Math.min(value, 32767); },
    get height() { return this._height; },
    set height(value) { this._height = value; },
  };
  assert.deepEqual(fitCanvasToDisplaySize(canvas), { width: 32767, height: 100, ratio: 2 });
  assert.equal(canvas.width, 32767);
});
