// The control checks the research page scripts share, split out so Node
// can check them without a browser. The page scripts own their state.
// This module only says whether a value may touch it, and runs a list
// of steps so one throwing step does not stop the rest.

const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);

/**
 * A control value as a finite number inside [lo, hi]. Numbers and
 * numeric strings are read. Anything else, including NaN, Infinity,
 * booleans, and empty text, falls back instead of being stored.
 * The fallback is clamped too, so the result is always in range
 * when the bounds themselves are finite and ordered.
 */
export function controlValue(value, lo, hi, fallback) {
  let n = NaN;
  if (typeof value === "number") n = value;
  else if (typeof value === "string" && value.trim() !== "") n = Number(value);
  if (!Number.isFinite(n)) n = typeof fallback === "number" && Number.isFinite(fallback) ? fallback : lo;
  return clamp(n, lo, hi);
}

/** A whole-number control value, such as a matrix scale exponent. */
export function controlStep(value, lo, hi, fallback) {
  return Math.round(controlValue(value, lo, hi, fallback));
}

/**
 * A choice from a known list, or null when the value is not on it.
 * Callers refuse a null pick before they store anything.
 */
export function choiceValue(value, allowed) {
  return Array.isArray(allowed) && allowed.includes(value) ? value : null;
}

/**
 * Run each named step in order, catching per step. Returns the results
 * by name and the failures, so a caller can carry on with what started
 * and still say what did not. A step that is not a function is a failure,
 * not a stop.
 */
export function runSteps(steps) {
  const results = {};
  const failures = [];
  for (const [name, fn] of steps) {
    try {
      if (typeof fn !== "function") throw new TypeError(`${name} is not a function`);
      results[name] = fn();
    } catch (error) {
      failures.push({ name, error });
      console.error(`page step ${name}`, error);
    }
  }
  return { results, failures };
}

/**
 * Buttons that act as one choice. A click on the button already pressed
 * changes nothing and runs nothing. Otherwise the pick runs first. Only a
 * pick that does not return false moves `aria-pressed`, so a refused value
 * leaves the accessibility tree and the stored choice as they were.
 */
export function pressable(buttons, onPick) {
  for (const b of buttons) b.addEventListener("click", () => {
    if (b.getAttribute("aria-pressed") === "true") return; // already the choice: a repeat click changes nothing
    if (onPick(b) === false) return;
    for (const o of buttons) o.setAttribute("aria-pressed", o === b ? "true" : "false");
  });
}

/**
 * Throttle text updates so numbers stay readable and screen readers calm.
 * A throttled write is flushed once the hand stops, so the last value
 * always lands. Clock and timers can be handed in for tests.
 */
export function writer(el, every = 120, clock = {}) {
  const now = clock.now || (() => performance.now());
  const setTimer = clock.setTimeout || ((fn, ms) => setTimeout(fn, ms));
  const clearTimer = clock.clearTimeout || ((id) => clearTimeout(id));
  let last = 0, pending = "", timer = 0;
  const flush = () => {
    timer = 0;
    last = now();
    if (el && el.textContent !== pending) el.textContent = pending;
  };
  return (text, force = false) => {
    pending = text;
    if (!el) return;
    const at = now();
    if (force || at - last >= every) { clearTimer(timer); flush(); }
    else if (!timer) timer = setTimer(flush, every - (at - last));
  };
}

/**
 * One step of a shown value easing toward its target. A bad target keeps
 * the shown value. A shown value that is already bad snaps to the target.
 * A bad or backwards frame step does not move it. Still means snap.
 */
export function easedValue(current, target, dt, still = false) {
  if (!Number.isFinite(target)) return current;
  if (!Number.isFinite(current) || still) return target;
  const d = target - current;
  if (Math.abs(d) < 1e-6) return target;
  if (!Number.isFinite(dt) || dt <= 0) return current;
  return current + d * Math.min(1, dt * 7);
}
