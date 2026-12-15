// Checks for the demo mount options in site/assets/demos-options.js.
// demos.js itself needs a browser; the option checks are pure.
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  mixerDemoOptions,
  cellDemoOptions,
  cellDemoState,
  cellItems,
  cellPickPoint,
  glyphDemoOptions,
  glyphChars,
} from "../site/assets/demos-options.js";

const PRESETS = {
  calm: { rounding: 0.85, density: 0.3, hue: 0.5444, contrast: 0.05 },
  sharp: { rounding: 0.0, density: 0.1, hue: 0.2778, contrast: 0.01 },
  airy: { rounding: 1.0, density: 0.85, hue: 0.8111, contrast: 0.2 },
};

test("mixer options keep the shipped defaults and clean values", () => {
  const d = mixerDemoOptions(undefined, PRESETS);
  assert.deepEqual(d.names, ["calm", "sharp", "airy"]);
  assert.deepEqual(d.weights, [0.5, 0.25, 0.25]);
  assert.equal(d.showPresets, false);
  const c = mixerDemoOptions({ showPresets: true, weights: [0, 0, 0], onChange: () => {} }, PRESETS);
  assert.equal(c.showPresets, true);
  assert.deepEqual(c.weights, [0, 0, 0]);
  // Hue wraps in the mixer, so any finite number of turns is fine.
  const wrapped = structuredClone(PRESETS);
  wrapped.calm.hue = 2.5444;
  assert.equal(mixerDemoOptions({ presets: wrapped }, PRESETS).names.length, 3);
});

test("mixer options refuse a preset count the triangle cannot show", () => {
  const two = { calm: PRESETS.calm, sharp: PRESETS.sharp };
  assert.throws(() => mixerDemoOptions({ presets: two }, PRESETS), RangeError);
  const four = { ...PRESETS, extra: PRESETS.calm };
  assert.throws(() => mixerDemoOptions({ presets: four }, PRESETS), RangeError);
  assert.throws(() => mixerDemoOptions({ presets: null }, PRESETS), TypeError);
  assert.throws(() => mixerDemoOptions(null, PRESETS), TypeError);
  assert.throws(() => mixerDemoOptions({ preset: PRESETS }, PRESETS), TypeError);
});

test("mixer options refuse bad preset fields, weights, and flags", () => {
  const bad = (patch) => {
    const p = structuredClone(PRESETS);
    Object.assign(p.calm, patch);
    return () => mixerDemoOptions({ presets: p }, PRESETS);
  };
  assert.throws(bad({ rounding: undefined }), TypeError);
  assert.throws(bad({ density: NaN }), TypeError);
  assert.throws(bad({ hue: "0.5" }), TypeError);
  assert.throws(bad({ contrast: 1.5 }), RangeError);
  assert.throws(bad({ rounding: -0.1 }), RangeError);
  assert.throws(() => mixerDemoOptions({ weights: [0.5, 0.5] }, PRESETS), TypeError);
  assert.throws(() => mixerDemoOptions({ weights: [0.5, "0.25", 0.25] }, PRESETS), TypeError);
  assert.throws(() => mixerDemoOptions({ weights: [0.5, -1, 0.25] }, PRESETS), RangeError);
  assert.throws(() => mixerDemoOptions({ showPresets: "false" }, PRESETS), TypeError);
  assert.throws(() => mixerDemoOptions({ onChange: "x" }, PRESETS), TypeError);
});

test("cell options keep the shipped values and slider ranges", () => {
  assert.deepEqual(cellDemoOptions(undefined), { count: 9, width: 640, height: 380, controls: true });
  assert.deepEqual(cellDemoOptions({ count: 9, width: 600, height: 360 }), {
    count: 9,
    width: 600,
    height: 360,
    controls: true,
  });
  // Without controls, larger demos stay available.
  assert.equal(cellDemoOptions({ count: 40, width: 1200, height: 800, controls: false }).count, 40);
});

test("cell options refuse counts and sizes the demo cannot draw", () => {
  assert.throws(() => cellDemoOptions({ count: 1 }), RangeError);
  assert.throws(() => cellDemoOptions({ count: 0 }), RangeError);
  assert.throws(() => cellDemoOptions({ count: NaN }), TypeError);
  assert.throws(() => cellDemoOptions({ count: 2.5 }), TypeError);
  assert.throws(() => cellDemoOptions({ count: 19 }), RangeError);
  assert.throws(() => cellDemoOptions({ width: NaN }), TypeError);
  assert.throws(() => cellDemoOptions({ width: 10000 }), RangeError);
  assert.throws(() => cellDemoOptions({ height: -10, controls: false }), RangeError);
  assert.throws(() => cellDemoOptions({ controls: "false" }), TypeError);
  assert.throws(() => cellDemoOptions({ counts: 9 }), TypeError);
});

test("cell state is rechecked before a redraw", () => {
  const state = { count: 9, width: 640, height: 380, gap: 12, padding: 16, seed: 7 };
  assert.deepEqual(cellDemoState(state, true), { ...state, controls: true });
  assert.throws(() => cellDemoState({ ...state, count: 1 }, true), RangeError);
  assert.throws(() => cellDemoState({ ...state, gap: -1 }, true), RangeError);
  assert.throws(() => cellDemoState({ ...state, padding: 61 }, true), RangeError);
  assert.throws(() => cellDemoState({ ...state, seed: 1.5 }, true), TypeError);
  assert.throws(() => cellDemoState(null, true), TypeError);
});

test("cell items match the values the demo drew before", () => {
  const items = cellItems(9, 7);
  assert.equal(items.length, 9);
  assert.deepEqual(items.map((i) => i.weight), [0.2, 0.86, 0.47, 0.88, 0.15, 0.77, 0.26, 0.15, 0.15]);
  assert.equal(items[0].label, "c1 0.20");
  assert.throws(() => cellItems(1, 7), RangeError);
  assert.throws(() => cellItems(9, "7"), TypeError);
});

test("cell pick point places events and ignores unplaceable ones", () => {
  const rect = { left: 10, top: 20, width: 320, height: 190 };
  assert.deepEqual(cellPickPoint({ clientX: 170, clientY: 115 }, rect, 640, 380), [320, 190]);
  assert.equal(cellPickPoint({ clientX: NaN, clientY: 115 }, rect, 640, 380), null);
  assert.equal(cellPickPoint({ clientX: 170, clientY: 115 }, { ...rect, width: 0 }, 640, 380), null);
  assert.equal(cellPickPoint(null, rect, 640, 380), null);
  assert.equal(cellPickPoint({ clientX: 170, clientY: 115 }, null, 640, 380), null);
});

test("glyph options keep the shipped values and refuse bad ones", () => {
  assert.deepEqual(glyphDemoOptions(undefined), { text: "EIDO 5X7", scale: 6, controls: true });
  assert.deepEqual(glyphDemoOptions({ text: "EIDO 5X7", scale: 6 }), {
    text: "EIDO 5X7",
    scale: 6,
    controls: true,
  });
  assert.equal(glyphDemoOptions({ scale: 20, controls: false }).scale, 20);
  assert.throws(() => glyphDemoOptions({ text: 123 }), TypeError);
  assert.throws(() => glyphDemoOptions({ text: null }), TypeError);
  assert.throws(() => glyphDemoOptions({ scale: NaN }), TypeError);
  assert.throws(() => glyphDemoOptions({ scale: -6 }), RangeError);
  assert.throws(() => glyphDemoOptions({ scale: "6" }), TypeError);
  assert.throws(() => glyphDemoOptions({ scale: 13 }), RangeError);
  assert.throws(() => glyphDemoOptions({ controls: "false" }), TypeError);
});

test("glyph text is cut by character, not by UTF-16 unit", () => {
  assert.deepEqual(glyphChars("EIDO 5X7"), [..."EIDO 5X7"]);
  const text = "x".repeat(23) + "\u{1F600}" + "tail";
  const chars = glyphChars(text);
  assert.equal(chars.length, 24);
  assert.equal(chars[23], "\u{1F600}");
  assert.equal(glyphChars(text, 16).join(""), "x".repeat(16));
  assert.throws(() => glyphChars(123), TypeError);
});
