// Option checks for the live demos in demos.js. Pure: no DOM, so the
// checks run under node --test. Every mount validates through here
// before it appends anything to its host.

function isPlainObject(v) {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

function optionsObject(options, allowed, who) {
  if (options === undefined) return {};
  if (!isPlainObject(options)) throw new TypeError(`${who} options must be an object`);
  for (const k of Object.keys(options)) {
    if (!allowed.includes(k)) throw new TypeError(`${who} has no option named ${k}`);
  }
  return options;
}

function finiteNumber(v, name) {
  if (typeof v !== "number" || !Number.isFinite(v)) {
    throw new TypeError(`${name} must be a finite number`);
  }
  return v;
}

function unitNumber(v, name) {
  finiteNumber(v, name);
  if (v < 0 || v > 1) throw new RangeError(`${name} must be between 0 and 1`);
  return v;
}

function booleanOption(v, name, fallback) {
  if (v === undefined) return fallback;
  if (typeof v !== "boolean") throw new TypeError(`${name} must be true or false`);
  return v;
}

function ranged(v, name, min, max) {
  finiteNumber(v, name);
  if (v < min || v > max) throw new RangeError(`${name} must be between ${min} and ${max}`);
  return v;
}

function integerIn(v, name, min, max) {
  if (typeof v !== "number" || !Number.isInteger(v)) {
    throw new TypeError(`${name} must be a whole number`);
  }
  if (v < min || v > max) throw new RangeError(`${name} must be between ${min} and ${max}`);
  return v;
}

/**
 * The mixer pad is a triangle, so it blends exactly three presets.
 * Rounding, density, and contrast are unit values. Hue is any finite
 * number of turns; the mixer wraps it. Weights are three finite
 * numbers at or above zero; the pad normalises them, and three zeros
 * keep the pad behaviour of starting on the first preset.
 */
export function mixerDemoOptions(options, defaultPresets) {
  const o = optionsObject(options, ["presets", "weights", "showPresets", "onChange"], "mountMixerDemo");
  const presets = o.presets === undefined ? defaultPresets : o.presets;
  if (!isPlainObject(presets)) throw new TypeError("presets must be an object");
  const names = Object.keys(presets);
  if (names.length !== 3) {
    throw new RangeError(`presets must hold exactly three presets, got ${names.length}`);
  }
  for (const n of names) {
    const p = presets[n];
    if (!isPlainObject(p)) throw new TypeError(`preset ${n} must be an object`);
    unitNumber(p.rounding, `preset ${n} rounding`);
    unitNumber(p.density, `preset ${n} density`);
    finiteNumber(p.hue, `preset ${n} hue`);
    unitNumber(p.contrast, `preset ${n} contrast`);
  }
  const weights = o.weights === undefined ? [0.5, 0.25, 0.25] : o.weights;
  if (!Array.isArray(weights) || weights.length !== 3) {
    throw new TypeError("weights must be an array of three numbers");
  }
  weights.forEach((w, i) => {
    finiteNumber(w, `weights[${i}]`);
    if (w < 0) throw new RangeError(`weights[${i}] must be at or above 0`);
  });
  const showPresets = booleanOption(o.showPresets, "showPresets", false);
  if (o.onChange !== undefined && typeof o.onChange !== "function") {
    throw new TypeError("onChange must be a function");
  }
  return { presets, names, weights: weights.slice(), showPresets, onChange: o.onChange };
}

// Slider ranges for the cell demo controls. Without controls the demo
// accepts any count of two or more and any positive size; with
// controls the starting values must sit inside the sliders, so the
// state and the slider position agree.
export const CELL_RANGES = {
  count: [2, 18],
  width: [240, 720],
  height: [200, 520],
  gap: [0, 40],
  padding: [0, 60],
};

export function cellDemoOptions(options) {
  const o = optionsObject(options, ["count", "width", "height", "controls"], "mountCellDemo");
  const controls = booleanOption(o.controls, "controls", true);
  const count = o.count === undefined ? 9 : o.count;
  const width = o.width === undefined ? 640 : o.width;
  const height = o.height === undefined ? 380 : o.height;
  if (controls) {
    integerIn(count, "count", ...CELL_RANGES.count);
    ranged(width, "width", ...CELL_RANGES.width);
    ranged(height, "height", ...CELL_RANGES.height);
  } else {
    integerIn(count, "count", 2, Number.MAX_SAFE_INTEGER);
    finiteNumber(width, "width");
    finiteNumber(height, "height");
    if (width <= 0) throw new RangeError("width must be above 0");
    if (height <= 0) throw new RangeError("height must be above 0");
  }
  return { count, width, height, controls };
}

/**
 * Recheck the mutable cell state before a redraw replaces the
 * drawing. Gap and padding always stay inside their slider ranges;
 * count, width, and height follow the same rule as the mount.
 */
export function cellDemoState(state, controls) {
  if (!isPlainObject(state)) throw new TypeError("cell demo state must be an object");
  const base = cellDemoOptions({ count: state.count, width: state.width, height: state.height, controls });
  const gap = ranged(state.gap, "gap", ...CELL_RANGES.gap);
  const padding = ranged(state.padding, "padding", ...CELL_RANGES.padding);
  if (typeof state.seed !== "number" || !Number.isInteger(state.seed)) {
    throw new TypeError("seed must be a whole number");
  }
  return { ...base, gap, padding, seed: state.seed };
}

/** Deterministic values for the cell demo, as before. */
export function cellItems(count, seed) {
  integerIn(count, "count", 2, Number.MAX_SAFE_INTEGER);
  if (typeof seed !== "number" || !Number.isInteger(seed)) {
    throw new TypeError("seed must be a whole number");
  }
  let s = seed >>> 0 || 1;
  const rnd = () => ((s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 4294967296);
  return Array.from({ length: count }, (_, i) => {
    const weight = Math.round((0.15 + rnd() ** 2 * 0.85) * 100) / 100;
    return { weight, labelLength: `c${i + 1} ${weight.toFixed(2)}`.length, label: `c${i + 1} ${weight.toFixed(2)}` };
  });
}

/**
 * Place a pointer event in cell-demo coordinates. Returns null when
 * the event or the svg rect cannot be placed, so the handler can
 * ignore it instead of feeding Infinity or NaN to hitTest.
 */
export function cellPickPoint(ev, rect, width, height) {
  if (!ev || !rect) return null;
  const { clientX, clientY } = ev;
  const { left, top, width: rectWidth, height: rectHeight } = rect;
  for (const v of [clientX, clientY, left, top, rectWidth, rectHeight, width, height]) {
    if (typeof v !== "number" || !Number.isFinite(v)) return null;
  }
  if (rectWidth <= 0 || rectHeight <= 0) return null;
  return [((clientX - left) / rectWidth) * width, ((clientY - top) / rectHeight) * height];
}

export const GLYPH_SCALE_RANGE = [2, 12];

export function glyphDemoOptions(options) {
  const o = optionsObject(options, ["text", "scale", "controls"], "mountGlyphDemo");
  const controls = booleanOption(o.controls, "controls", true);
  const text = o.text === undefined ? "EIDO 5X7" : o.text;
  if (typeof text !== "string") throw new TypeError("text must be a string");
  const scale = o.scale === undefined ? 6 : o.scale;
  if (controls) {
    integerIn(scale, "scale", ...GLYPH_SCALE_RANGE);
  } else {
    finiteNumber(scale, "scale");
    if (scale <= 0) throw new RangeError("scale must be above 0");
  }
  return { text, scale, controls };
}

/** First maxChars characters of text, cut by character, not by UTF-16 unit. */
export function glyphChars(text, maxChars = 24) {
  if (typeof text !== "string") throw new TypeError("text must be a string");
  integerIn(maxChars, "maxChars", 0, Number.MAX_SAFE_INTEGER);
  return [...text].slice(0, maxChars);
}
