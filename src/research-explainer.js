/**
 * Research explainer primitives.
 *
 * These functions are for small, inspectable models that let a reader poke the
 * mechanism instead of trusting a picture. The toy-cell loop is deliberately
 * illustrative. It is not a benchmark, a forecast, or evidence for the Weft
 * experimental record.
 */

const TAU = Math.PI * 2;

// The bounds were trusted. String, boolean, and null bounds coerced,
// an infinite bound was accepted, and a NaN bound threw an error naming
// the wrong argument. rangeProgress coerced its value, read 0 or NaN
// for an infinite bound, and overflowed on a huge finite span. Value
// and bounds are now checked by name, and the percent is computed in
// halves so the span cannot overflow.
function checkFinite(name, value) {
  if (!Number.isFinite(value)) throw new TypeError(`${name} must be a finite number`);
  return value;
}

export function clamp(value, min, max) {
  checkFinite("value", value);
  checkFinite("min", min);
  checkFinite("max", max);
  if (min > max) throw new RangeError("min must be <= max");
  return Math.min(max, Math.max(min, value));
}

/** A small deterministic PRNG. Returns values in [0, 1). */
export function seededRandom(seed) {
  let state = Number(seed) >>> 0;
  if (state === 0) state = 0x9e3779b9;
  return function random() {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state / 4294967296;
  };
}

export function rangeProgress(value, min, max) {
  checkFinite("value", value);
  checkFinite("min", min);
  checkFinite("max", max);
  if (!(min < max)) throw new RangeError("min must be < max");
  const v = clamp(value, min, max);
  return ((v / 2 - min / 2) / (max / 2 - min / 2)) * 100;
}

// formatMetric trusted its options. A fractional precision truncated
// in silence, a string or boolean precision coerced, and null or NaN
// printed zero decimal places. An out-of-range precision threw from
// inside toFixed, naming no argument, and a non-finite value returned
// "n/a" before any of that was reached. A mistyped key was dropped, so
// the readout printed at the default precision. A small negative value
// that rounds to zero kept its minus sign and printed "-0.000".
// Options are now checked by name before the value, and a rounded
// zero prints without a minus sign.
const FORMAT_METRIC_KEYS = ["precision", "signed", "suffix"];

export function formatMetric(value, options = {}) {
  const opts = options ?? {};
  if (typeof opts !== "object" || Array.isArray(opts)) {
    throw new TypeError("formatMetric: options must be a plain object");
  }
  const proto = Object.getPrototypeOf(opts);
  if (proto !== Object.prototype && proto !== null) {
    throw new TypeError("formatMetric: options must be a plain object");
  }
  const unknown = Object.keys(opts).filter((key) => !FORMAT_METRIC_KEYS.includes(key));
  if (unknown.length > 0) {
    throw new TypeError(
      `formatMetric: unknown option${unknown.length > 1 ? "s" : ""} ${unknown.join(", ")}; known options are ${FORMAT_METRIC_KEYS.join(", ")}`,
    );
  }
  const precision = opts.precision ?? 3;
  if (!Number.isInteger(precision) || precision < 0 || precision > 100) {
    throw new RangeError("formatMetric: precision must be an integer between 0 and 100");
  }
  const signed = opts.signed ?? false;
  if (typeof signed !== "boolean") {
    throw new TypeError("formatMetric: signed must be a boolean");
  }
  const suffix = opts.suffix ?? "";
  if (typeof suffix !== "string") {
    throw new TypeError("formatMetric: suffix must be a string");
  }
  if (!Number.isFinite(value)) return "n/a";
  const normalized = Math.abs(value) < 10 ** -(precision + 1) ? 0 : value;
  const text = Math.abs(normalized).toFixed(precision);
  const roundsToZero = /^0(\.0+)?$/.test(text);
  if (normalized < 0 && !roundsToZero) return `-${text}${suffix}`;
  return `${signed ? "+" : ""}${text}${suffix}`;
}

function copyMatrix(matrix) {
  return matrix.map((row) => row.slice());
}

// The two matrix norms trusted their inputs. coreDrift truncated and
// clamped coreRows in silence, so a fractional or negative count read
// 0 for a core that had moved, printed as 0.000000. It checked no
// shape, so a wider after row had cells ignored and a narrower one
// read NaN. Both norms coerced string entries and squared each
// difference, so a large finite difference overflowed to Infinity.
// Shape, entries, and coreRows are now checked by name, and the norm
// accumulates with Math.hypot.
function checkMatrices(name, before, after) {
  for (const [label, matrix] of [
    ["before", before],
    ["after", after],
  ]) {
    if (!Array.isArray(matrix)) {
      throw new TypeError(`${name}: ${label} must be an array of array rows`);
    }
    for (let i = 0; i < matrix.length; i += 1) {
      if (!Array.isArray(matrix[i])) {
        throw new TypeError(`${name}: ${label}[${i}] must be an array row`);
      }
      for (let j = 0; j < matrix[i].length; j += 1) {
        const value = matrix[i][j];
        if (typeof value !== "number" || !Number.isFinite(value)) {
          throw new TypeError(`${name}: ${label}[${i}][${j}] must be a finite number`);
        }
      }
    }
  }
  if (before.length !== after.length) {
    throw new RangeError(`${name}: matrices must have the same row count`);
  }
  for (let i = 0; i < before.length; i += 1) {
    if (before[i].length !== after[i].length) {
      throw new RangeError(`${name}: matrices must have the same column count in row ${i}`);
    }
  }
}

function matrixNorm(before, after, rows) {
  let norm = 0;
  for (let i = 0; i < rows; i += 1) {
    for (let j = 0; j < before[i].length; j += 1) {
      norm = Math.hypot(norm, after[i][j] - before[i][j]);
    }
  }
  return norm;
}

export function matrixDisplacement(before, after) {
  checkMatrices("matrixDisplacement", before, after);
  return matrixNorm(before, after, before.length);
}

export function coreDrift(before, after, coreRows) {
  checkMatrices("coreDrift", before, after);
  if (!Number.isInteger(coreRows) || coreRows < 0 || coreRows > before.length) {
    throw new RangeError(
      `coreDrift: coreRows must be an integer between 0 and ${before.length}`,
    );
  }
  return matrixNorm(before, after, coreRows);
}

/**
 * Build a deterministic 8x8 toy matrix with a frozen-looking core.
 * Rows before `coreRows` follow one scale, plastic rows follow a tenth of it.
 */
export function makeToyCell(seed = 20261112, options = {}) {
  const { size = 8, coreRows = 2 } = options;
  if (!Number.isInteger(size) || size < 4) throw new RangeError("size must be an integer >= 4");
  if (!Number.isInteger(coreRows) || coreRows < 1 || coreRows >= size) {
    throw new RangeError("coreRows must be an integer in [1, size - 1]");
  }
  const random = seededRandom(seed);
  const matrix = [];
  for (let i = 0; i < size; i += 1) {
    const row = [];
    const scale = i < coreRows ? 0.32 : 0.035;
    for (let j = 0; j < size; j += 1) row.push((random() * 2 - 1) * scale);
    matrix.push(row);
  }
  return Object.freeze({
    seed: Number(seed) >>> 0,
    size,
    coreRows,
    matrix: Object.freeze(matrix.map((row) => Object.freeze(row))),
    accepted: 0,
    rejected: 0,
    displacement: 0,
    illustrative: true,
  });
}

// The cell shape was trusted. coreRows 0 let the core move, a NaN
// entry was accepted with a NaN displacement, and bad fields coerced
// or threw property errors naming no field. The shape makeToyCell
// builds is now checked by name before a step or a metrics read.
function checkToyCell(cell) {
  if (!cell || typeof cell !== "object" || Array.isArray(cell)) {
    throw new TypeError("cell must be an object");
  }
  if (!Number.isInteger(cell.seed) || cell.seed < 0 || cell.seed > 4294967295) {
    throw new TypeError("cell.seed must be an integer between 0 and 4294967295");
  }
  if (!Number.isInteger(cell.size) || cell.size < 4) {
    throw new TypeError("cell.size must be an integer of at least 4");
  }
  if (!Number.isInteger(cell.coreRows) || cell.coreRows < 1 || cell.coreRows >= cell.size) {
    throw new TypeError("cell.coreRows must be an integer between 1 and cell.size - 1");
  }
  for (const field of ["accepted", "rejected"]) {
    if (!Number.isInteger(cell[field]) || cell[field] < 0) {
      throw new TypeError(`cell.${field} must be an integer of at least 0`);
    }
  }
  if (!Number.isFinite(cell.displacement) || cell.displacement < 0) {
    throw new TypeError("cell.displacement must be a finite number of at least 0");
  }
  if (!Array.isArray(cell.matrix) || cell.matrix.length !== cell.size) {
    throw new TypeError("cell.matrix must be an array of cell.size rows");
  }
  for (let i = 0; i < cell.size; i += 1) {
    const row = cell.matrix[i];
    if (!Array.isArray(row) || row.length !== cell.size) {
      throw new TypeError(`cell.matrix[${i}] must be an array of cell.size entries`);
    }
    for (let j = 0; j < cell.size; j += 1) {
      if (!Number.isFinite(row[j])) {
        throw new TypeError(`cell.matrix[${i}][${j}] must be a finite number`);
      }
    }
  }
  return cell;
}

/** One deterministic A/B perturbation. The core rows stay untouched by construction. */
export function stepToyCell(cell, options = {}) {
  checkToyCell(cell);
  const radius = clamp(Number(options.radius ?? 1.2), 0.05, 3);
  const novelty = clamp(Number(options.novelty ?? 0.35), 0, 1);
  const after = copyMatrix(cell.matrix);
  const marker = (cell.seed ^ Math.imul(cell.accepted + 1, 2654435761) ^ Math.imul(cell.rejected + 1, 1597334677)) >>> 0;
  const random = seededRandom(marker);
  const plasticRows = cell.size - cell.coreRows;
  const touched = Math.max(1, Math.round(novelty * plasticRows));
  for (let k = 0; k < touched; k += 1) {
    const i = cell.coreRows + Math.floor(random() * plasticRows);
    const j = Math.floor(random() * cell.size);
    after[i][j] = clamp(after[i][j] + (random() * 2 - 1) * 0.09, -1.5, 1.5);
  }
  const displacement = matrixDisplacement(cell.matrix, after);
  if (displacement > radius) {
    return Object.freeze({
      ...cell,
      rejected: cell.rejected + 1,
      accepted: cell.accepted,
      displacement,
    });
  }
  return Object.freeze({
    ...cell,
    matrix: Object.freeze(after.map((row) => Object.freeze(row))),
    accepted: cell.accepted + 1,
    displacement,
  });
}

export function toyCellMetrics(cell) {
  checkToyCell(cell);
  return {
    displacement: cell.displacement,
    coreRows: cell.coreRows,
    accepted: cell.accepted,
    rejected: cell.rejected,
    frozenCore: cell.coreRows > 0,
  };
}

// The pixel ratio cap used to reach clamp(Number(...)) unchecked, inside
// the first render. A NaN or non-numeric cap threw "value must be finite"
// from the clamp, naming no option, after the mount had already wired
// every handler and booked the tick loop, with no handle to tear it down.
// The check names the option and runs before any wiring. Null and
// undefined count as absent and take the default cap of 2. A finite cap
// still clamps to the range 1 to 4.
function checkMaxPixelRatio(options) {
  const value = options?.maxPixelRatio;
  if (value === null || value === undefined) return 2;
  if (typeof value !== "number" || !Number.isFinite(value)) {
    let shown;
    try {
      shown = typeof value === "string" ? JSON.stringify(value) : String(value);
    } catch {
      shown = typeof value;
    }
    throw new TypeError(
      `research explainer canvasOptions.maxPixelRatio must be a finite number, got ${shown}`,
    );
  }
  return clamp(value, 1, 4);
}

/** Fit a canvas to its CSS size and device pixel ratio. Returns the drawing size. */
export function fitCanvasToDisplaySize(canvas, options) {
  const maxPixelRatio = checkMaxPixelRatio(options);
  const deviceRatio = window.devicePixelRatio;
  const ratio = clamp(
    Number.isFinite(deviceRatio) && deviceRatio > 0 ? deviceRatio : 1,
    1,
    maxPixelRatio,
  );
  // The client size was trusted. NaN and Infinity sizes were assigned
  // to the canvas and returned, bad sizes coerced, and a canvas that
  // capped the size still reported the requested size. The size is
  // now checked by name, and the return reads the canvas back.
  if (!canvas || typeof canvas !== "object") {
    throw new TypeError("canvas must be an object");
  }
  for (const field of ["clientWidth", "clientHeight"]) {
    if (!Number.isFinite(canvas[field]) || canvas[field] < 0) {
      throw new TypeError(`canvas.${field} must be a finite number of at least 0`);
    }
  }
  const width = Math.max(1, Math.floor(canvas.clientWidth * ratio));
  const height = Math.max(1, Math.floor(canvas.clientHeight * ratio));
  if (!Number.isFinite(width)) {
    throw new RangeError("canvas.clientWidth is too large to fit at this pixel ratio");
  }
  if (!Number.isFinite(height)) {
    throw new RangeError("canvas.clientHeight is too large to fit at this pixel ratio");
  }
  if (canvas.width !== width) canvas.width = width;
  if (canvas.height !== height) canvas.height = height;
  return { width: canvas.width, height: canvas.height, ratio };
}

// Every callback in this module is synchronous. A promise returned from
// one used to become the state itself, or be dropped, and the readout
// read undefined from then on. The check names the callback and fails at
// the call, before the state, the visuals, or the readout move. The
// rejection is swallowed: the error thrown here already reports the
// mistake, and an unhandled rejection would report it a second time.
function checkSynchronous(name, value) {
  if (value === null || (typeof value !== "object" && typeof value !== "function")) return value;
  if (typeof value.then !== "function") return value;
  Promise.resolve(value).catch(() => {});
  throw new TypeError(`research explainer ${name} must not be a promise; callbacks are synchronous`);
}

const mountedRoots = new WeakSet();

function isPlainObject(value) {
  if (value === null || typeof value !== "object") return false;
  const prototype = Object.getPrototypeOf(value);
  return prototype === Object.prototype || prototype === null;
}

// The actions map is read through the prototype chain, so a host may build
// it on a prototype of its own. What is rejected is a built-in instance or
// a non-object: every level of the chain below Object.prototype must read
// as a plain host object, which a Map, an array, or a string never does.
function isActionsMap(value) {
  if (value === null || typeof value !== "object") return false;
  for (let level = value; level && level !== Object.prototype; level = Object.getPrototypeOf(level)) {
    if (Object.prototype.toString.call(level) !== "[object Object]") return false;
  }
  return true;
}

function shapeName(value) {
  if (value === null) return "null";
  if (Array.isArray(value)) return "an array";
  return `a ${typeof value}`;
}

/**
 * Check the config shape before anything is wired. A callback that is not a
 * function, or an `actions` value that is not a map, otherwise mounts clean
 * and fails on first use, or leaves a readout stale with no error. Null and
 * undefined count as absent. The state itself is not checked: a number or
 * string state is a host choice that works today.
 */
function checkExplainerConfig(config) {
  const gaps = [];
  if (!isPlainObject(config)) {
    throw new TypeError(
      `research explainer config must be a plain object, got ${shapeName(config)}`,
    );
  }
  // Actions are looked up through the prototype chain (see lookupAction),
  // so a host may build the map on a prototype of its own and an inherited
  // action still runs. What this check rejects is what is not a host object
  // at all: a Map, an array, a string. A chain of plain host objects below
  // Object.prototype is accepted; a built-in instance is not.
  const actions = config.actions;
  if (actions !== null && actions !== undefined && !isActionsMap(actions)) {
    gaps.push(`actions must be a plain object, got ${shapeName(actions)}`);
  }
  const canvasOptions = config.canvasOptions;
  if (canvasOptions !== null && canvasOptions !== undefined && !isPlainObject(canvasOptions)) {
    gaps.push(`canvasOptions must be a plain object, got ${shapeName(canvasOptions)}`);
  }
  if (actions !== null && actions !== undefined && isActionsMap(actions)) {
    for (const [name, action] of Object.entries(actions)) {
      if (typeof action !== "function") {
        gaps.push(`actions.${name} must be a function, got ${shapeName(action)}`);
      }
    }
  }
  for (const key of ["segment", "range", "kpis", "render", "tick"]) {
    const value = config[key];
    if (value !== null && value !== undefined && typeof value !== "function") {
      gaps.push(`${key} must be a function, got ${shapeName(value)}`);
    }
  }
  if (gaps.length > 0) {
    throw new TypeError(`research explainer config: ${gaps.join("; ")}`);
  }
}

const EXPLAINER_CONFIG_KEYS = [
  "initialState",
  "actions",
  "segment",
  "range",
  "kpis",
  "render",
  "tick",
  "canvasOptions",
];

/**
 * Check the config keys before anything is wired. A mistyped key, such as
 * `kpi` for `kpis` or `onTick` for `tick`, otherwise mounts clean while the
 * readout stays stale, the button stays dead, or the loop never starts, with
 * no error naming the key. Only own enumerable string keys are checked: a
 * non-enumerable key and a symbol key cannot be a mistyped option name. The
 * values under known keys are not checked here.
 */
function checkExplainerConfigKeys(config) {
  if (config === null || typeof config !== "object") return;
  const gaps = [];
  for (const key of Object.keys(config)) {
    if (!EXPLAINER_CONFIG_KEYS.includes(key)) {
      gaps.push(`unknown key "${key}"`);
    }
  }
  const canvasOptions = config.canvasOptions;
  if (
    canvasOptions !== null &&
    typeof canvasOptions === "object" &&
    !Array.isArray(canvasOptions)
  ) {
    for (const key of Object.keys(canvasOptions)) {
      if (key !== "maxPixelRatio") {
        gaps.push(`unknown canvasOptions key "${key}"`);
      }
    }
  }
  if (gaps.length > 0) {
    throw new TypeError(
      `research explainer config: ${gaps.join("; ")} ` +
        `(known keys: ${EXPLAINER_CONFIG_KEYS.join(", ")}; ` +
        `known canvasOptions keys: maxPixelRatio)`,
    );
  }
}

// An action name comes from page markup. A plain lookup follows the
// prototype chain, so a button named "toString" or "constructor" wires
// a built-in member the host never defined, and the click runs it with
// the host state. The lookup walks the host chain and stops before
// Object.prototype. A name found only there counts as missing. An
// action the host defines, own or inherited, still runs.
function lookupAction(actions, name) {
  for (let level = actions; level && level !== Object.prototype; level = Object.getPrototypeOf(level)) {
    if (Object.hasOwn(level, name)) return level[name];
  }
  return undefined;
}

/** Mount actions, segmented buttons and live values inside `root`. */
export function mountResearchExplainer(root, config) {
  checkExplainerConfigKeys(config);
  // Parts outside the wiring stay silent: a segment button with no
  // group is dead, a second stage canvas stays blank, and two range
  // inputs with one name fight over one output. Check the parts
  // before registering anything.
  const stages = [...root.querySelectorAll("[data-stage]")];
  if (stages.length === 0) throw new Error("research explainer needs a [data-stage] canvas");
  const segmentGroups = [...root.querySelectorAll("[data-segment-group]")].map((group) => ({
    group,
    name: group.dataset.segmentGroup,
    buttons: [...group.querySelectorAll("button[data-segment]")],
  }));
  const rangeInputs = [...root.querySelectorAll("input[data-range]")];
  const partGaps = [];
  if (stages.length > 1) partGaps.push(`${stages.length} [data-stage] elements, needs exactly one`);
  if (typeof stages[0].getContext !== "function") {
    partGaps.push("[data-stage] is not a canvas");
  }
  const groupedButtons = new Map();
  for (const { buttons } of segmentGroups) {
    for (const button of buttons) groupedButtons.set(button, (groupedButtons.get(button) ?? 0) + 1);
  }
  for (const element of root.querySelectorAll("[data-segment]")) {
    const homes = groupedButtons.get(element) ?? 0;
    if (homes === 0) {
      partGaps.push(`segment "${element.dataset.segment}" sits in no group`);
    } else if (homes > 1) {
      partGaps.push(`segment "${element.dataset.segment}" sits in ${homes} groups`);
    }
  }
  const wiredRanges = new Set(rangeInputs);
  for (const element of root.querySelectorAll("[data-range]")) {
    if (!wiredRanges.has(element)) {
      partGaps.push(`range "${element.dataset.range}" is not a range input`);
    }
  }
  const seenRangeNames = new Set();
  for (const input of rangeInputs) {
    const name = input.dataset.range;
    if (seenRangeNames.has(name)) {
      const gap = `range "${name}" appears more than once`;
      if (!partGaps.includes(gap)) partGaps.push(gap);
    }
    seenRangeNames.add(name);
  }
  if (partGaps.length > 0) {
    throw new Error(`research explainer parts do not fit the wiring: ${partGaps.join(", ")}`);
  }
  let canvas = stages[0];
  let ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("could not acquire a 2D canvas context");
  // Names are used as written, so a blank name wires a dead control and
  // a padded name reaches the host with its padding. Reject both at
  // mount instead of trimming, which would change the name a host
  // compares against and could collide two names. A space inside a
  // name is fine. The check runs before anything is registered, so a
  // failed mount leaves no handlers behind.
  const nameGaps = new Set();
  const checkName = (kind, value) => {
    if (typeof value !== "string" || value.trim() === "") {
      nameGaps.add(`${kind} name is blank`);
    } else if (value !== value.trim()) {
      nameGaps.add(`${kind} name ${JSON.stringify(value)} has leading or trailing space`);
    }
  };
  for (const el of root.querySelectorAll("[data-action]")) checkName("data-action", el.dataset.action);
  for (const el of root.querySelectorAll("[data-segment-group]")) {
    checkName("data-segment-group", el.dataset.segmentGroup);
  }
  for (const el of root.querySelectorAll("[data-segment]")) checkName("data-segment", el.dataset.segment);
  for (const el of root.querySelectorAll("[data-range]")) checkName("data-range", el.dataset.range);
  for (const el of root.querySelectorAll("[data-range-output]")) {
    checkName("data-range-output", el.dataset.rangeOutput);
  }
  for (const el of root.querySelectorAll("[data-kpi]")) checkName("data-kpi", el.dataset.kpi);
  if (nameGaps.size > 0) {
    throw new Error(`research explainer names need fixing: ${[...nameGaps].join("; ")}`);
  }
  // A plain range input crashed the mount: Number("") is 0 for both
  // bounds, so the first sync threw "min must be < max" after the action,
  // segment, and range handlers were registered, and those handlers stayed
  // live with no handle to remove them. Read the bounds the way the browser
  // does — a missing or non-numeric min counts as 0 and a missing or
  // non-numeric max counts as 100 — and check every range input before
  // anything is registered, so a failed check registers no handlers,
  // observes nothing, and renders nothing.
  const rangeBound = (raw, fallback) => {
    const value = Number(raw);
    return String(raw ?? "").trim() !== "" && Number.isFinite(value) ? value : fallback;
  };
  const rangeBounds = (input) => ({
    min: rangeBound(input.min, 0),
    max: rangeBound(input.max, 100),
  });
  const rangeGaps = [];
  for (const input of rangeInputs) {
    const name = input.dataset.range;
    if (input.type !== "range") {
      rangeGaps.push(`range "${name}" is a ${input.type || "text"} input, needs type="range"`);
      continue;
    }
    const { min, max } = rangeBounds(input);
    if (!(min < max)) {
      rangeGaps.push(`range "${name}" has min ${min} at or above max ${max}`);
    }
  }
  if (rangeGaps.length > 0) {
    throw new Error(`research explainer range inputs do not fit the wiring: ${rangeGaps.join(", ")}`);
  }
  const actionButtons = [...root.querySelectorAll("[data-action]")];
  // A button with no type attribute is a submit button, and no click
  // handler stopped the default. Inside a form, the first click submitted
  // and reloaded the page. A reset segment button moved the sliders with
  // no input event, so state and outputs kept the old values. A data-action
  // on a link followed its href, and on a div it mounted as a mouse-only
  // control. Check the controls before registering anything: every action
  // element must be a button or input with type="button", and every segment
  // button must carry type="button". One error names every gap.
  const controlGaps = [];
  const describeControl = (el) => {
    const tag = String(el.tagName ?? "").toLowerCase() || "element";
    const article = /^[aeiou]/.test(tag) ? "an" : "a";
    return el.type ? `${article} ${tag} type="${el.type}"` : `${article} ${tag}`;
  };
  for (const button of actionButtons) {
    const tag = String(button.tagName ?? "").toUpperCase();
    if (!((tag === "BUTTON" || tag === "INPUT") && button.type === "button")) {
      controlGaps.push(
        `action "${button.dataset.action}" is ${describeControl(button)}, needs type="button"`,
      );
    }
  }
  for (const { name, buttons } of segmentGroups) {
    for (const button of buttons) {
      if (button.type !== "button") {
        controlGaps.push(
          `segment "${name}/${button.dataset.segment}" is ${describeControl(button)}, needs type="button"`,
        );
      }
    }
  }
  if (controlGaps.length > 0) {
    throw new Error(
      `research explainer controls do not fit the wiring: ${controlGaps.join(", ")}`,
    );
  }
  // Checked and captured before anything is wired. Rendering from the
  // captured cap means a host mutating its options object after mount
  // cannot strand the readout behind an advanced state.
  const canvasOptions = { maxPixelRatio: checkMaxPixelRatio(config.canvasOptions) };
  let state = checkSynchronous("initialState", config.initialState);
  // A browser blocks a real click on a disabled control. It does not
  // block one marked aria-disabled, which is how a host shows a control
  // as unavailable while keeping it focusable. The handlers check the
  // control as it is when the event arrives, so a control disabled at
  // mount and enabled later works with no remount.
  const isDisabled = (el) =>
    el.disabled === true || el.getAttribute?.("aria-disabled") === "true";
  // The controls on the page are the starting values a reader sees. Feed
  // them through the same functions a press or a move uses, before any
  // handler is registered and before the first render, so the state, the
  // sliders, and the active segment button agree from the start. A group
  // with no active button makes no call. If several buttons in one group
  // carry the active mark, the last one wins. A handler that is not a
  // function is named by the wiring check below, so the feeding skips it
  // here instead of failing on the call. A handler that returns a promise
  // fails here at the call, before anything is registered, so a mount
  // that would read a promise as the state never starts.
  if (typeof config.segment === "function") {
    for (const group of root.querySelectorAll("[data-segment-group]")) {
      for (const button of group.querySelectorAll("button[data-segment]")) {
        if (button.classList?.contains("is-active")) {
          state =
            checkSynchronous(
              "segment",
              config.segment(state, group.dataset.segmentGroup, button.dataset.segment, root),
            ) ?? state;
        }
      }
    }
  }
  if (typeof config.range === "function") {
    for (const input of root.querySelectorAll("input[data-range]")) {
      state =
        checkSynchronous("range", config.range(state, input.dataset.range, Number(input.value), root)) ??
        state;
    }
  }
  const disposers = [];
  // Every control handler is tracked in one map, keyed by the element,
  // so a refresh can wire what was added since mount, unwire what left
  // the page or changed name, and never register a handler twice.
  const wired = new Map();
  const unwire = (element) => {
    wired.get(element)?.dispose();
    wired.delete(element);
  };
  const reduced = window.matchMedia?.("(prefers-reduced-motion: reduce)");
  const frames = [];
  // A second mount on a live root registered a second set of handlers
  // with separate state, so one click ran the action twice, and a mount
  // whose setup threw left its handlers registered with no handle to
  // remove them. The lifecycle below fixes both: one mount per root,
  // setup inside a guard that unwinds what it registered, a destroy
  // that is safe to repeat and frees the root, and a render that rests
  // on a destroyed handle.
  let destroyed = false;
  let resizeObserver;
  let lastBox = null;

  const destroy = () => {
    if (destroyed) return;
    destroyed = true;
    for (const frame of frames) window.cancelAnimationFrame(frame);
    for (const element of [...wired.keys()]) unwire(element);
    for (const dispose of disposers) dispose();
    resizeObserver?.disconnect();
    mountedRoots.delete(root);
  };

  // The stage is looked up on every render, the way KPI targets are. A host
  // that swaps the canvas gets the new canvas drawn and watched. A missing
  // stage, or a new stage with no 2D context, fails the render with the same
  // errors mount raises and draws nothing. The last good canvas is kept, so
  // a working stage put back recovers on the next render. The lookup reads
  // the same [data-stage] list the mount checked, so a second stage or a
  // stage that is not a canvas fails the way the mount parts check fails.
  const currentStage = () => {
    const stages = [...root.querySelectorAll("[data-stage]")];
    if (stages.length === 0) {
      throw new Error("research explainer needs a [data-stage] canvas");
    }
    if (stages.length > 1) {
      throw new Error(
        `research explainer parts do not fit the wiring: ${stages.length} [data-stage] elements, needs exactly one`,
      );
    }
    const next = stages[0];
    if (next === canvas) return;
    if (typeof next.getContext !== "function") {
      throw new Error("research explainer parts do not fit the wiring: [data-stage] is not a canvas");
    }
    const nextCtx = next.getContext("2d");
    if (!nextCtx) throw new Error("could not acquire a 2D canvas context");
    const previous = canvas;
    canvas = next;
    ctx = nextCtx;
    if (resizeObserver) {
      if (typeof resizeObserver.unobserve === "function") {
        resizeObserver.unobserve(previous);
      } else {
        resizeObserver.disconnect();
      }
      resizeObserver.observe(canvas);
    }
  };

  // A misshapen segment group disagrees with itself in silence: an
  // empty group never fires, duplicate values move the active mark
  // with no state change, and two groups with one name show two
  // answers. Check the shape before registering anything. The segment
  // groups are read once at the top of the mount, above, and shared by
  // every check and by the wiring below.
  const segmentGaps = [];
  const seenNames = new Set();
  for (const { name, buttons } of segmentGroups) {
    if (seenNames.has(name)) {
      const gap = `segment group "${name}" appears more than once`;
      if (!segmentGaps.includes(gap)) segmentGaps.push(gap);
    }
    seenNames.add(name);
    if (buttons.length === 0) {
      segmentGaps.push(`segment group "${name}" has no buttons`);
      continue;
    }
    const seenValues = new Set();
    for (const button of buttons) {
      const value = button.dataset.segment;
      if (seenValues.has(value)) {
        const gap = `segment group "${name}" repeats value "${value}"`;
        if (!segmentGaps.includes(gap)) segmentGaps.push(gap);
      }
      seenValues.add(value);
    }
    const active = buttons.filter((button) => button.classList.contains("is-active"));
    if (active.length !== 1) {
      segmentGaps.push(`segment group "${name}" starts with ${active.length} active buttons`);
    } else if (buttons.some(
      (button) => button.getAttribute("aria-pressed") !== (button === active[0] ? "true" : "false"),
    )) {
      segmentGaps.push(`segment group "${name}" has aria-pressed out of step with the active button`);
    }
  }
  if (segmentGaps.length > 0) {
    throw new Error(`research explainer segment groups are misshapen: ${segmentGaps.join(", ")}`);
  }

  // A readout with no match keeps its starting text and looks live. A
  // KPI name with no target was dropped on every render, a KPI target
  // with no value kept its starting text, and a range output with no
  // input never synced. Compare the names by dataset, so a name
  // carrying a quote still matches, and collect every gap. The targets
  // map keeps every target for a name, so duplicate readouts all update.
  const kpiReadouts = (forState) => {
    // A string or array return would otherwise be read as entries named by
    // index, and a number would write nothing. Both leave the named
    // readouts stale with no error, so the shape is checked before any
    // target is written. This runs on every call, so the mount check and
    // every render check the return the same way.
    const kpiValues = checkSynchronous("kpis", config.kpis?.(forState));
    if (kpiValues !== null && kpiValues !== undefined && !isPlainObject(kpiValues)) {
      throw new TypeError(
        `research explainer kpis must return a plain object, null, or undefined, got ${shapeName(kpiValues)}`,
      );
    }
    const entries = Object.entries(kpiValues ?? {});
    const targets = new Map();
    for (const target of root.querySelectorAll("[data-kpi]")) {
      const name = target.dataset.kpi;
      if (!targets.has(name)) targets.set(name, []);
      targets.get(name).push(target);
    }
    const gaps = [];
    for (const [name] of entries) {
      if (!targets.has(name)) gaps.push(`kpi "${name}" has no target`);
    }
    for (const name of targets.keys()) {
      if (!entries.some(([entry]) => entry === name)) {
        gaps.push(`kpi target "${name}" has no value`);
      }
    }
    return { entries, targets, gaps };
  };

  const render = () => {
    if (destroyed) return;
    currentStage();
    // Readouts are worked out first, values turned to text included. If the
    // kpis function throws, or a value cannot be turned to text, the canvas
    // and every readout keep the last good frame. Clearing first and writing
    // readouts last left a fresh drawing beside stale numbers, and a value
    // that failed part way left some readouts new and the rest stale.
    // Every render also checks the readouts again, so a KPI key that appears
    // or drops in a later state fails at that render and draws nothing.
    const { entries, targets, gaps } = kpiReadouts(state);
    if (gaps.length > 0) {
      throw new Error(`research explainer readouts do not match: ${gaps.join(", ")}`);
    }
    const readouts = entries.map(([name, value]) => [name, String(value)]);
    const { width, height, ratio } = fitCanvasToDisplaySize(canvas, canvasOptions);
    lastBox = { width, height };
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, width, height);
    try {
      checkSynchronous("render", config.render?.(ctx, state, { width, height, ratio }));
    } finally {
      // A drawing that throws part way cannot be undone. The readouts can
      // still match the state, so they are written either way and the error
      // still reaches the caller. Targets come from the dataset-matched map,
      // so every target with the name updates.
      for (const [name, text] of readouts) {
        for (const target of targets.get(name) ?? []) {
          if (target.textContent !== text) target.textContent = text;
        }
      }
    }
  };

  // A resize callback used to draw at the same canvas size, including
  // the observer's first callback after mount. Render only when the
  // backing size actually changed; the window resize fallback uses the
  // same check.
  const renderOnResize = () => {
    if (destroyed || !lastBox) return;
    // The same captured cap and device-ratio guard the render uses, so a
    // host mutating its options object after mount changes nothing here
    // either.
    const deviceRatio = window.devicePixelRatio;
    const ratio = clamp(
      Number.isFinite(deviceRatio) && deviceRatio > 0 ? deviceRatio : 1,
      1,
      canvasOptions.maxPixelRatio,
    );
    const width = Math.max(1, Math.floor(canvas.clientWidth * ratio));
    const height = Math.max(1, Math.floor(canvas.clientHeight * ratio));
    if (width === lastBox.width && height === lastBox.height) return;
    render();
  };

  // Wire the controls on the page now. A control already wired under the
  // same name keeps its one handler. A control that left the page, or whose
  // name changed, is unwired. On refresh, a control wired for the first
  // time feeds the state: a new range value goes through the range
  // function, and a new segment button carrying the active mark goes
  // through the segment function and becomes the one active button in its
  // group. Existing controls are not fed again, so a refresh cannot undo
  // a state change an action made. Range outputs are looked up when
  // syncing, so an output added after mount still receives values.
  const wireControls = (feedNew) => {
    const seen = new Set();
    const freshSegments = [];
    const freshRanges = [];
    const claim = (element, key, group) => {
      seen.add(element);
      const existing = wired.get(element);
      if (existing && existing.key === key && existing.group === group) return false;
      if (existing) unwire(element);
      return true;
    };

    for (const button of root.querySelectorAll("[data-action]")) {
      // The lookup stops before Object.prototype, so a name found only
      // there wires nothing, the same as any other undefined name.
      const action = lookupAction(config.actions, button.dataset.action);
      if (typeof action !== "function") continue;
      if (!claim(button, `action:${button.dataset.action}`)) continue;
      const onClick = (event) => {
        // The default is stopped even when the type changed after mount,
        // so a control turned into a submit button still cannot submit.
        event?.preventDefault();
        // A control that is disabled when the event arrives rests: no
        // handler call, no state change, no active mark change, no render.
        if (isDisabled(button)) return;
        const next = checkSynchronous(`action "${button.dataset.action}"`, action(state, root));
        state = next ?? state;
        render();
      };
      button.addEventListener("click", onClick);
      wired.set(button, {
        key: `action:${button.dataset.action}`,
        dispose: () => button.removeEventListener("click", onClick),
      });
    }

    for (const group of root.querySelectorAll("[data-segment-group]")) {
      const name = group.dataset.segmentGroup;
      for (const button of group.querySelectorAll("button[data-segment]")) {
        const key = `segment:${name}:${button.dataset.segment}`;
        if (!claim(button, key, group)) continue;
        const onClick = (event) => {
          // The default is stopped before the rest, so a repeat press on
          // the active button and a type changed after mount still cannot
          // submit or reset.
          event?.preventDefault();
          if (isDisabled(button)) return;
          if (button.classList.contains("is-active") && button.getAttribute("aria-pressed") === "true") return;
          const next = checkSynchronous(
            "segment",
            config.segment?.(state, name, button.dataset.segment, root),
          );
          state = next ?? state;
          for (const sibling of group.querySelectorAll("button[data-segment]")) {
            const active = sibling === button;
            if (sibling.classList.contains("is-active") !== active) sibling.classList.toggle("is-active", active);
            const pressed = active ? "true" : "false";
            if (sibling.getAttribute("aria-pressed") !== pressed) sibling.setAttribute("aria-pressed", pressed);
          }
          render();
        };
        button.addEventListener("click", onClick);
        wired.set(button, {
          key,
          group,
          dispose: () => button.removeEventListener("click", onClick),
        });
        freshSegments.push({ group, name, button });
      }
    }

    for (const input of root.querySelectorAll("input[data-range]")) {
      const name = input.dataset.range;
      const key = `range:${name}`;
      if (!claim(input, key)) continue;
      const sync = () => {
        // The bounds are read the way the browser reads them, so a plain
        // range input with no min or max syncs on the defaults 0 and 100
        // instead of throwing.
        const { min, max } = rangeBounds(input);
        const progress = `${rangeProgress(Number(input.value), min, max).toFixed(1)}%`;
        if (input.style.getPropertyValue?.("--progress") !== progress) input.style.setProperty("--progress", progress);
        // Outputs are matched by dataset, so a name carrying a quote still
        // reaches its readout, and every output for the name updates.
        for (const output of root.querySelectorAll("[data-range-output]")) {
          if (output.dataset.rangeOutput === name && output.textContent !== input.value) {
            output.textContent = input.value;
          }
        }
      };
      // The browser moves the thumb before the input event fires. If the host
      // range function throws or returns a promise, the state, drawing, and
      // readout stay at the old value, so the thumb goes back to the last
      // value that landed and the output and progress fill sync to it. The
      // error still reaches the caller. The last landed value moves only
      // after a call that succeeds and passes the promise check.
      let landed = input.value;
      const onInput = () => {
        if (isDisabled(input)) return;
        let next;
        try {
          next = checkSynchronous("range", config.range?.(state, name, Number(input.value), root));
        } catch (error) {
          input.value = landed;
          sync();
          throw error;
        }
        state = next ?? state;
        sync();
        landed = input.value;
        render();
      };
      input.addEventListener("input", onInput);
      wired.set(input, {
        key,
        sync,
        dispose: () => input.removeEventListener("input", onInput),
      });
      freshRanges.push({ name, input });
    }

    for (const element of [...wired.keys()]) {
      if (!seen.has(element)) unwire(element);
    }

    if (feedNew) {
      for (const { group, name, button } of freshSegments) {
        if (!button.classList?.contains("is-active")) continue;
        state =
          checkSynchronous("segment", config.segment?.(state, name, button.dataset.segment, root)) ?? state;
        for (const sibling of group.querySelectorAll("button[data-segment]")) {
          const active = sibling === button;
          if (sibling.classList.contains("is-active") !== active) sibling.classList.toggle("is-active", active);
          const pressed = active ? "true" : "false";
          if (sibling.getAttribute("aria-pressed") !== pressed) sibling.setAttribute("aria-pressed", pressed);
        }
      }
      for (const { name, input } of freshRanges) {
        state =
          checkSynchronous("range", config.range?.(state, name, Number(input.value), root)) ?? state;
      }
    }

    for (const entry of wired.values()) entry.sync?.();
  };

  // A refresh after destroy does nothing; a live handle wires what the
  // page gained since mount and renders once with the result.
  const refresh = () => {
    if (destroyed) return;
    wireControls(true);
    render();
  };

  // A control with no handler looks live and does nothing, or moves its
  // own visuals while the state stays put. Name every gap at mount,
  // before anything is registered. A root with no controls of a kind
  // needs no handler for that kind. The action lookup stops before
  // Object.prototype, so a name found only there counts as missing,
  // the same as any other undefined name.
  const unwired = [];
  for (const button of actionButtons) {
    const name = button.dataset.action;
    if (typeof lookupAction(config.actions, name) !== "function" && !unwired.includes(`action "${name}"`)) {
      unwired.push(`action "${name}"`);
    }
  }
  if (typeof config.segment !== "function") {
    for (const { name, buttons } of segmentGroups) {
      if (buttons.length > 0 && !unwired.includes(`segment group "${name}"`)) {
        unwired.push(`segment group "${name}"`);
      }
    }
  }
  if (typeof config.range !== "function") {
    for (const input of rangeInputs) {
      const name = input.dataset.range;
      if (!unwired.includes(`range "${name}"`)) unwired.push(`range "${name}"`);
    }
  }
  if (unwired.length > 0) {
    throw new Error(`research explainer controls have no function handler: ${unwired.join(", ")}`);
  }

  // The config shape is checked before any handler is registered, anything
  // is observed, or anything renders. It runs after the read-only checks
  // above, and after the wiring check in particular: a control whose
  // handler is missing or is not a function is named by that check from
  // the controls on the page, and this check names the shape gaps in the
  // config itself, so a host fixes the wiring in one pass. It also runs
  // before the readout comparison below, which calls kpis, so a kpis that
  // is not a function is named here instead of throwing on the call.
  checkExplainerConfig(config);

  // The mount compares the readouts before registering anything, so a
  // typo in one name fails here instead of shipping a readout frozen at
  // its placeholder. One error names every gap. A root with no readouts
  // needs no kpis function.
  const mountGaps = kpiReadouts(state).gaps;
  const rangeNames = new Set(rangeInputs.map((input) => input.dataset.range));
  for (const output of root.querySelectorAll("[data-range-output]")) {
    const name = output.dataset.rangeOutput;
    const gap = `range output "${name}" has no input`;
    if (!rangeNames.has(name) && !mountGaps.includes(gap)) mountGaps.push(gap);
  }
  if (mountGaps.length > 0) {
    throw new Error(`research explainer readouts do not match: ${mountGaps.join(", ")}`);
  }

  // One mount per root. The guard sits after the checks above so a
  // second mount that is also misshapen still names its gaps first,
  // and a second mount on a live root throws here, before registering
  // anything, leaving the first mount untouched. Destroy frees the
  // root, so a remount after destroy works.
  if (mountedRoots.has(root)) {
    throw new Error("research explainer is already mounted on this root; destroy the first handle before mounting again");
  }

  try {
    mountedRoots.add(root);

    wireControls(false);

    if (typeof ResizeObserver === "function") {
      resizeObserver = new ResizeObserver(renderOnResize);
      resizeObserver.observe(canvas);
    } else {
      window.addEventListener("resize", renderOnResize);
      disposers.push(() => window.removeEventListener("resize", renderOnResize));
    }

    const start = () => {
      if (reduced?.matches || !config.tick) return;
      const tick = () => {
        let promised = false;
        try {
          const result = config.tick(state, root);
          try {
            // A promise returned from tick fails at the call and stops the
            // loop, so the error is reported once instead of every frame.
            checkSynchronous("tick", result);
          } catch (error) {
            promised = true;
            throw error;
          }
          state = result ?? state;
          render();
        } finally {
          // One frame that throws must not end the loop for good. The next
          // frame is booked either way, and the error still reaches the
          // page — except for a promise return, which stops the loop.
          if (!promised) frames.push(window.requestAnimationFrame(tick));
        }
      };
      frames.push(window.requestAnimationFrame(tick));
    };
    start();
    render();
  } catch (error) {
    // A throw during setup removes the handlers, disconnects the
    // observer, cancels the frames, frees the root, and rethrows the
    // original error, so a failed mount leaves nothing behind.
    destroy();
    throw error;
  }

  return {
    getState: () => state,
    render,
    refresh,
    destroy,
  };
}
