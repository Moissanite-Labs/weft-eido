/**
 * Barycentric Aesthetic Mixer (Eido, formerly Weft codebase C7)
 * ========================================================
 * Implements the continuous design-token interpolation and circular mean hue
 * (`atan2(sum(w_i * sin(theta_i)), sum(w_i * cos(theta_i)))`) specified in
 * `weft-corpus:weft/design/discovery.md:208-259`, `weft-corpus:weft/design/core.md:237-292`, and
 * `weft-corpus:weft/design/baryonic.md`.
 *
 * Fixes Issue #24 (P12): hues wrap continuously across the 0.0 / 1.0 boundary
 * on the unit circle instead of averaging linearly through 0.50 (cyan).
 */

function isRecord(value) {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function token(preset, key, name) {
  const value = preset[key];
  if (value === undefined) return 0;
  if (typeof value !== "number" || !Number.isFinite(value)) {
    throw new TypeError(`preset "${name}" ${key} must be a finite number`);
  }
  return value;
}

export function mixAestheticPresets(presets, weights) {
  if (!isRecord(presets)) {
    throw new TypeError("presets must be an object");
  }
  if (weights !== undefined && weights !== null && !isRecord(weights)) {
    throw new TypeError("weights must be an object");
  }
  const keys = Object.keys(presets);
  if (keys.length === 0) {
    return { rounding: 0.18, density: 0.55, hue: 0.22, contrast: 0.12 };
  }

  // Negative weights clamp to 0, as before. Scaling by the largest weight
  // first keeps huge and tiny weights in range: 1e308 + 1e308 used to make
  // the total Infinity and every share 0, and a total under 1e-9 used to
  // drop the smaller presets entirely.
  const raw = {};
  let largest = 0;
  for (const k of keys) {
    const value = weights?.[k];
    if (value !== undefined && (typeof value !== "number" || !Number.isFinite(value))) {
      throw new TypeError(`weight for "${k}" must be a finite number`);
    }
    raw[k] = Math.max(0, value ?? 0);
    if (raw[k] > largest) largest = raw[k];
  }

  const norm = {};
  if (largest === 0) {
    norm[keys[0]] = 1.0;
    for (let i = 1; i < keys.length; i++) norm[keys[i]] = 0.0;
  } else {
    let total = 0;
    for (const k of keys) total += raw[k];
    if (total > 1e-9 && largest <= 1e150) {
      for (const k of keys) norm[k] = raw[k] / total;
    } else {
      let scaledTotal = 0;
      for (const k of keys) scaledTotal += raw[k] / largest;
      for (const k of keys) norm[k] = raw[k] / largest / scaledTotal;
    }
  }

  let rounding = 0;
  let density = 0;
  let contrast = 0;
  let sinSum = 0;
  let cosSum = 0;

  for (const k of keys) {
    const w = norm[k];
    const p = presets[k];
    if (!isRecord(p)) {
      throw new TypeError(`preset "${k}" must be an object`);
    }
    const hRaw = p.hue !== undefined ? token(p, "hue", k) : token(p, "hue_shift", k);
    const hUnit = ((hRaw % 1.0) + 1.0) % 1.0;
    const theta = hUnit * Math.PI * 2.0;

    rounding += w * token(p, "rounding", k);
    density += w * token(p, "density", k);
    contrast += w * token(p, "contrast", k);
    sinSum += w * Math.sin(theta);
    cosSum += w * Math.cos(theta);
  }

  let meanHue = 0.0;
  if (Math.hypot(sinSum, cosSum) > 1e-9) {
    meanHue = Math.atan2(sinSum, cosSum) / (Math.PI * 2.0);
    if (meanHue < 0.0) meanHue += 1.0;
    if (meanHue >= 1.0 - 1e-12) meanHue = 0.0;
  }

  return {
    rounding,
    density,
    hue: meanHue,
    contrast,
  };
}

export class AestheticMixer {
  constructor() {
    this.activeSlices = [
      { id: "native_base", weight: 1.0, rounding: 0.85, density: 0.30, hue_shift: 0.12, contrast: 0.05 },
      { id: "neon_terminal", weight: 0.0, rounding: 0.0, density: 0.10, hue_shift: 0.45, contrast: 0.01 },
      { id: "airy_pastel", weight: 0.0, rounding: 1.0, density: 0.85, hue_shift: 0.85, contrast: 0.20 },
    ];
  }

  setSliceWeight(id, weight) {
    if (typeof weight !== "number" || !Number.isFinite(weight)) {
      throw new TypeError("weight must be a finite number");
    }
    const slice = Array.isArray(this.activeSlices)
      ? this.activeSlices.find((s) => isRecord(s) && s.id === id)
      : undefined;
    if (!slice) throw new RangeError(`unknown slice "${id}"`);
    slice.weight = Math.max(0, weight);
  }

  calculateUnifiedAestheticVector() {
    if (!Array.isArray(this.activeSlices)) {
      throw new TypeError("activeSlices must be an array");
    }
    const presets = {};
    const weights = {};
    for (const slice of this.activeSlices) {
      if (!isRecord(slice) || typeof slice.id !== "string" || slice.id === "") {
        throw new TypeError("each slice needs a non-empty string id");
      }
      if (Object.hasOwn(presets, slice.id)) {
        throw new RangeError(`duplicate slice id "${slice.id}"`);
      }
      presets[slice.id] = {
        rounding: slice.rounding,
        density: slice.density,
        hue: slice.hue_shift,
        contrast: slice.contrast,
      };
      weights[slice.id] = slice.weight;
    }
    return mixAestheticPresets(presets, weights);
  }
}
