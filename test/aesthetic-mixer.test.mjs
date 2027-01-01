import assert from "node:assert/strict";
import test from "node:test";
import { AestheticMixer, mixAestheticPresets } from "../src/aesthetic-mixer.js";

test("circular mean hue wraps across 0.0/1.0 boundary (0.95 and 0.05 -> 0.0 red, not 0.50 cyan)", () => {
  const presets = {
    crimson_left: { rounding: 0.2, density: 0.4, hue: 0.95, contrast: 0.1 },
    crimson_right: { rounding: 0.6, density: 0.8, hue: 0.05, contrast: 0.3 },
  };
  const out = mixAestheticPresets(presets, { crimson_left: 0.5, crimson_right: 0.5 });
  assert.ok(out.hue < 1e-6 || out.hue > 1.0 - 1e-6, `Expected circular hue ~0.0, got ${out.hue}`);
  assert.ok(Math.abs(out.rounding - 0.4) < 1e-6);
  assert.ok(Math.abs(out.density - 0.6) < 1e-6);
  assert.ok(Math.abs(out.contrast - 0.2) < 1e-6);
});

test("AestheticMixer class uses circular mean hue and normalizes weights", () => {
  const mixer = new AestheticMixer();
  mixer.activeSlices = [
    { id: "a", weight: 2.0, rounding: 0.1, density: 0.2, hue_shift: 0.90, contrast: 0.05 },
    { id: "b", weight: 2.0, rounding: 0.3, density: 0.4, hue_shift: 0.10, contrast: 0.15 },
  ];
  const vec = mixer.calculateUnifiedAestheticVector();
  assert.ok(vec.hue < 1e-6 || vec.hue > 1.0 - 1e-6, `Expected hue ~0.0, got ${vec.hue}`);
  assert.ok(Math.abs(vec.rounding - 0.2) < 1e-6);
});

test("bad shapes and non-finite numbers are refused, not loaded as numbers", () => {
  const presets = {
    a: { rounding: 0.2, density: 0.4, hue: 0.95, contrast: 0.1 },
    b: { rounding: 0.6, density: 0.8, hue: 0.05, contrast: 0.3 },
  };
  assert.throws(() => mixAestheticPresets(null, { a: 1 }), TypeError);
  assert.throws(() => mixAestheticPresets([{ hue: 0.5 }], [1]), TypeError);
  assert.throws(() => mixAestheticPresets({ a: null }, { a: 1 }), TypeError);
  assert.throws(() => mixAestheticPresets({ a: "x" }, { a: 1 }), TypeError);
  assert.throws(() => mixAestheticPresets(presets, "x"), TypeError);
  for (const bad of [NaN, Infinity, -Infinity, "3", true, null, [1]]) {
    assert.throws(() => mixAestheticPresets(presets, { a: bad, b: 1 }), TypeError, String(bad));
  }
  for (const key of ["rounding", "density", "hue", "contrast"]) {
    for (const bad of [NaN, Infinity, "0.5", true, null]) {
      assert.throws(
        () => mixAestheticPresets({ a: { ...presets.a, [key]: bad } }, { a: 1 }),
        TypeError,
        `${key}=${String(bad)}`,
      );
    }
  }
  assert.throws(
    () => mixAestheticPresets({ a: { hue_shift: NaN } }, { a: 1 }),
    TypeError,
  );
});

test("huge and tiny weights keep their shares", () => {
  const presets = {
    a: { rounding: 0.2, density: 0.4, hue: 0.95, contrast: 0.1 },
    b: { rounding: 0.6, density: 0.8, hue: 0.05, contrast: 0.3 },
  };
  for (const scale of [1e308, 1e-12, 1]) {
    const out = mixAestheticPresets(presets, { a: scale, b: scale });
    assert.ok(Math.abs(out.rounding - 0.4) < 1e-9, `scale ${scale}`);
    assert.ok(Math.abs(out.density - 0.6) < 1e-9, `scale ${scale}`);
    assert.ok(out.hue < 1e-6 || out.hue > 1.0 - 1e-6, `scale ${scale}`);
  }
  const tiny = mixAestheticPresets(presets, { a: 1e-12, b: 3e-12 });
  assert.ok(Math.abs(tiny.rounding - 0.5) < 1e-9);
});

test("kept behaviour: empty presets, all-zero weights, negative clamp, hue wrap", () => {
  assert.deepEqual(mixAestheticPresets({}, {}), {
    rounding: 0.18, density: 0.55, hue: 0.22, contrast: 0.12,
  });
  const presets = { a: { hue: 0.25 }, b: { hue: 0.75 } };
  assert.equal(mixAestheticPresets(presets, { a: 0, b: 0 }).hue, 0.25);
  assert.equal(mixAestheticPresets(presets, null).hue, 0.25);
  assert.equal(mixAestheticPresets(presets, { a: -5, b: 1 }).hue, 0.75);
  assert.equal(mixAestheticPresets({ a: { hue: 2.25 } }, { a: 1 }).hue, 0.25);
  assert.equal(mixAestheticPresets({ a: { hue_shift: -0.75 } }, { a: 1 }).hue, 0.25);
});

test("AestheticMixer refuses bad weights, unknown and duplicate slices", () => {
  const mixer = new AestheticMixer();
  for (const bad of [NaN, Infinity, "5", true, null]) {
    assert.throws(() => mixer.setSliceWeight("native_base", bad), TypeError, String(bad));
  }
  assert.throws(() => mixer.setSliceWeight("nope", 1), RangeError);
  mixer.setSliceWeight("native_base", -2);
  assert.equal(mixer.activeSlices[0].weight, 0);

  const dup = new AestheticMixer();
  dup.activeSlices = [
    { id: "a", weight: 1, rounding: 0, density: 0, hue_shift: 0, contrast: 0 },
    { id: "a", weight: 1, rounding: 1, density: 1, hue_shift: 0.5, contrast: 1 },
  ];
  assert.throws(() => dup.calculateUnifiedAestheticVector(), RangeError);

  const broken = new AestheticMixer();
  broken.activeSlices = null;
  assert.throws(() => broken.calculateUnifiedAestheticVector(), TypeError);
  broken.activeSlices = [{ weight: 1 }];
  assert.throws(() => broken.calculateUnifiedAestheticVector(), TypeError);
});
