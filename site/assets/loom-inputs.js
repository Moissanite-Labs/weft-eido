// The input checks for the loom's exported functions, split out so Node
// can check them without a browser. loom.js owns the state. This module
// only says whether a call may touch it, and in what shape.
//
// Every check refuses before loom.js changes anything, so a bad call
// leaves the hue, the drive, and the ripple list as they were.

const finite = (v) => typeof v === "number" && Number.isFinite(v);

/**
 * A hue in degrees, rounded and wrapped into [0, 360). Anything that is
 * not a finite number is refused, instead of storing NaN as the hue and
 * building a palette of NaN colours from it.
 */
export function hueDegrees(deg) {
  if (!finite(deg)) throw new TypeError(`setHue needs a finite number of degrees, got ${deg}`);
  return ((Math.round(deg) % 360) + 360) % 360;
}

/**
 * The drive state a page lends the medium: amps is null to release, or a
 * list of at least `harmonics` finite amplitudes. The list is copied, so
 * a caller mutating its own list later cannot poison the medium.
 * Energy is a finite number, clamped to [0, 1] as before.
 */
export function driveState(amps, energy = 0, harmonics = 7) {
  if (!finite(energy)) throw new TypeError(`drive needs a finite energy, got ${energy}`);
  const hold = energy < 0 ? 0 : energy > 1 ? 1 : energy;
  if (amps === null) return { amps: null, energy: hold };
  if (!Array.isArray(amps) || amps.length < harmonics) {
    throw new TypeError(`drive needs null or at least ${harmonics} amplitudes`);
  }
  for (const a of amps) {
    if (!finite(a)) throw new TypeError(`drive amplitudes must be finite numbers, got ${a}`);
  }
  return { amps: amps.slice(), energy: hold };
}

/**
 * One ripple, in viewport pixels. Coordinates and amplitude are finite
 * numbers. Width and speed, when given, are finite and positive: a zero
 * or NaN width makes the ripple maths return NaN, and a negative width
 * makes the glow gradient radius negative, which throws while drawing.
 * Defaults come from the caller, which knows the viewport.
 */
export function rippleSpec(x, y, amp = 1, opts = {}, defaults = {}) {
  if (!finite(x) || !finite(y)) throw new TypeError(`ripple needs finite coordinates, got ${x}, ${y}`);
  if (!finite(amp)) throw new TypeError(`ripple needs a finite amplitude, got ${amp}`);
  if (!opts || typeof opts !== "object" || Array.isArray(opts)) {
    throw new TypeError("ripple options must be an object");
  }
  for (const key of ["front", "slow"]) {
    if (opts[key] !== undefined && typeof opts[key] !== "boolean") {
      throw new TypeError(`ripple option ${key} must be a boolean, got ${opts[key]}`);
    }
  }
  const width = opts.width ?? defaults.width;
  const speed = opts.speed ?? (opts.slow ? defaults.slowSpeed : defaults.speed);
  if (!finite(width) || width <= 0) throw new RangeError(`ripple width must be a finite positive number, got ${width}`);
  if (!finite(speed) || speed <= 0) throw new RangeError(`ripple speed must be a finite positive number, got ${speed}`);
  return { x, y, amp, width, speed, front: !!opts.front, slow: !!opts.slow };
}

/** A scene needs a canvas that can give a 2d context and a frame function. */
export function sceneSpec(canvas, impl) {
  if (!canvas || typeof canvas.getContext !== "function") {
    throw new TypeError("scene needs a canvas");
  }
  if (!impl || typeof impl.frame !== "function") {
    throw new TypeError("scene needs an impl with a frame function");
  }
  return { canvas, impl };
}

/** A listener is a function. Anything else is refused at registration. */
export function listenerSpec(fn, name) {
  if (typeof fn !== "function") throw new TypeError(`${name} needs a function`);
  return fn;
}
