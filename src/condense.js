/**
 * Condensing prose (Eido module D2, reading).
 *
 * On a long page, skimming squeezes the writing. The reading score from
 * `reading-weave.js` decides; this module only acts on it. Read at a steady pace
 * and the page stays as written. Skim and the prose condenses, one level at a
 * time: concise prose, terse notes, caveman, and finally one line per section
 * (TL;DR). Only passages the reader has not read condense, so the page ends up
 * a map of how it was read. A floating ELI5 button offers a simple explanation
 * when skimming continues at TL;DR.
 *
 * It never loosens by itself. The reader brings the words back from the panel.
 * Condensed passages end with a ≈ marker, and pressing and holding one shows it
 * as written. Every level is written ahead of time (`condensed.json` beside the
 * page), so condensing is editing, not generation, and the full text stays the
 * one that counts: printing always prints it.
 *
 * Pure functions (hashing, word diff, the ratchet decision, validation,
 * skeletons) are exported and tested in Node. The DOM code runs only when
 * `setupCondense` is called, so importing this file touches no globals.
 */

/** Names of the levels, in order. Level 5 (ELI5) is reached only by its button or the panel. */
export const LEVELS = ["Full prose", "Concise", "Terse", "Caveman", "TL;DR", "ELI5"];
const SHORT = ["Full", "Concise", "Terse", "Caveman", "TL;DR", "ELI5"];
const TLDR = 4;
const ELI5 = 5;

/**
 * Ratchet thresholds. `STEP_AT[level]` is the restlessness at which the next squeeze
 * happens. Each squeeze spends the pressure that caused it, down to `SPENT`, so every
 * level is earned by more skimming. `WANDER_AT` is the pressure at which, still skimming
 * at TL;DR, the ELI5 button comes looking. `STEP_GAP` (ms) allows one squeeze at a time.
 */
export const THRESHOLDS = Object.freeze({
  STEP_AT: Object.freeze([0.3, 0.5, 0.5, 0.55]),
  SPENT: 0.2,
  WANDER_AT: 0.4,
  STEP_GAP: 1500,
});
const { STEP_AT, SPENT, WANDER_AT, STEP_GAP } = THRESHOLDS;
const PEEK_HOLD = 350; // ms
const WPM = 230;
const ELI5_TIP = "I still don’t get it, please explain wewwy simple";

const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);

/* ---------------------------------------------------------------- pure */

// The text helpers take strings. A missing text coerced to the word "null"
// would hash as that word and match a real passage, so a non-string throws
// here with the function named.
function checkText(value, name) {
  if (typeof value !== "string") throw new TypeError(`${name} text must be a string`);
  return value;
}

/** Collapse runs of whitespace to one space and trim: what is hashed. */
export function normalizeText(s) {
  return checkText(s, "normalizeText").replace(/\s+/g, " ").trim();
}

/**
 * FNV-1a, 32 bits, of the whitespace-normalised text, as eight lowercase hex digits.
 * Hashing is over UTF-16 code units, so it matches `String.prototype.charCodeAt`.
 */
export function hashText(s) {
  const t = normalizeText(checkText(s, "hashText"));
  let h = 0x811c9dc5;
  for (let i = 0; i < t.length; i++) {
    h ^= t.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h.toString(16).padStart(8, "0");
}

/** Count whitespace-separated words in plain text. */
export function countWords(text) {
  return (checkText(text, "countWords").match(/\S+/g) || []).length;
}

/**
 * The key two words are compared by: lower case, punctuation dropped. A word that is all
 * punctuation keeps its own text so it can still match itself.
 */
export function wordKey(word) {
  const t = checkText(word, "wordKey").trim().toLowerCase();
  return t.replace(/[^\p{L}\p{N}]/gu, "") || t;
}

/**
 * Longest common subsequence of two word-key arrays. Returns [keptInA, keptInB], two Sets of
 * indices. These words stay put while the rest are struck out or written in.
 */
export function keepers(a, b) {
  for (const [keys, name] of [[a, "keepers first argument"], [b, "keepers second argument"]]) {
    if (!Array.isArray(keys)) throw new TypeError(`${name} must be an array of strings`);
    for (const key of keys) {
      if (typeof key !== "string") throw new TypeError(`${name} entries must be strings`);
    }
  }
  const n = a.length, m = b.length, w = m + 1;
  const dp = new Uint32Array((n + 1) * w);
  for (let i = n - 1; i >= 0; i--)
    for (let j = m - 1; j >= 0; j--)
      dp[i * w + j] = a[i] === b[j] ? dp[(i + 1) * w + j + 1] + 1 : Math.max(dp[(i + 1) * w + j], dp[i * w + j + 1]);
  const ka = new Set(), kb = new Set();
  for (let i = 0, j = 0; i < n && j < m; ) {
    if (a[i] === b[j]) { ka.add(i++); kb.add(j++); }
    else if (dp[(i + 1) * w + j] >= dp[i * w + j + 1]) i++;
    else j++;
  }
  return [ka, kb];
}

/**
 * The squeeze decision. Given the reading score (restlessness, 0 to 1), the current level and
 * the time since the last squeeze, return the level to squeeze to, or null to stay. Squeezing
 * is automatic only up to Concise, Terse and Caveman, and on to TL;DR when the page has
 * sections to fold (`canFold`). ELI5 is never reached this way.
 */
// The ratchet helpers take a score, a level, and boolean options. A string
// score or level, a fractional level, or a "false" option is a wiring
// mistake. It throws here with the argument named, instead of coercing, or
// putting NaN on the panel meter.
function checkRatchet(restless, level) {
  if (typeof restless !== "number" || !Number.isFinite(restless)) {
    throw new TypeError("restless must be a finite number");
  }
  if (!Number.isInteger(level) || level < 0 || level >= LEVELS.length) {
    throw new TypeError(`level must be an integer from 0 to ${LEVELS.length - 1}`);
  }
}

function checkRatchetOptions(options, known) {
  if (options === undefined) return {};
  const proto = options !== null && typeof options === "object" ? Object.getPrototypeOf(options) : undefined;
  if (proto !== Object.prototype && proto !== null) throw new TypeError("options must be a plain object");
  for (const key of Object.keys(options)) {
    if (!known.includes(key)) throw new TypeError(`unknown option: ${key}`);
    if (typeof options[key] !== "boolean") throw new TypeError(`${key} must be a boolean`);
  }
  return options;
}

export function nextLevel(restless, level, sinceMs = Infinity, options) {
  checkRatchet(restless, level);
  if (typeof sinceMs !== "number" || Number.isNaN(sinceMs)) {
    throw new TypeError("sinceMs must be a number");
  }
  const { canFold = true } = checkRatchetOptions(options, ["canFold"]);
  const max = canFold ? TLDR : 3;
  if (level < max && restless >= STEP_AT[level] && sinceMs > STEP_GAP) return level + 1;
  return null;
}

/** True when the floating ELI5 button should come looking: still skimming at TL;DR. */
export function shouldWander(restless, level) {
  checkRatchet(restless, level);
  return level === TLDR && restless >= WANDER_AT;
}

/**
 * How full the panel meter is, 0 to 1: progress toward the next squeeze, or at TL;DR toward the
 * ELI5 button coming to find you.
 */
export function meterFill(restless, level, options) {
  checkRatchet(restless, level);
  const { canFold = true, off = false, wandering = false, eli5 = true } =
    checkRatchetOptions(options, ["canFold", "off", "wandering", "eli5"]);
  if (off) return 0;
  if (level < 3 || (canFold && level < TLDR)) {
    const base = level ? SPENT : 0;
    return clamp((restless - base) / (STEP_AT[level] - base), 0, 1);
  }
  if (level === TLDR && eli5) return wandering ? 1 : clamp((restless - SPENT) / (WANDER_AT - SPENT), 0, 1);
  return 1;
}

/**
 * Read a stored level value: a bare number from an older version, or
 * `{ level, lv }` with a level per passage hash. A missing or unreadable
 * value reads as level 0 with no passage levels, the same as a first visit.
 */
export function parseStoredLevel(raw) {
  if (raw == null) return { level: 0, lv: {} };
  let saved;
  try { saved = JSON.parse(raw); } catch { return { level: 0, lv: {} }; }
  if (typeof saved === "number") return { level: saved, lv: {} };
  if (saved && typeof saved === "object") {
    return { level: saved.level | 0, lv: saved.lv && typeof saved.lv === "object" ? saved.lv : {} };
  }
  return { level: 0, lv: {} };
}

const HEX8 = /^[0-9a-f]{8}$/;
const UNSAFE = /<\s*(script|iframe|object|embed)\b|\son[a-z]+\s*=|javascript:/i;
const plain = (html) => String(html).replace(/<[^>]*>/g, "");

// The data helpers take plain options and plain lists. A mistyped key, a
// "false" option, or a string list is a wiring mistake. It throws here with
// the option or argument named, instead of dropping in silence or writing an
// "undefined" key into the data.
function checkPlain(value, name, known) {
  const proto = value !== null && typeof value === "object" ? Object.getPrototypeOf(value) : undefined;
  if (proto !== Object.prototype && proto !== null) throw new TypeError(`${name} must be a plain object`);
  for (const key of Object.keys(value)) {
    if (!known.includes(key)) throw new TypeError(`unknown ${name} option: ${key}`);
  }
  return value;
}

function checkPassages(passages, name) {
  if (!Array.isArray(passages)) throw new TypeError(`${name} must be an array`);
  const seen = new Set();
  for (const p of passages) {
    if (!p || typeof p !== "object" || Array.isArray(p)) throw new TypeError(`${name} entries must be objects`);
    if (typeof p.hash !== "string" || !HEX8.test(p.hash)) throw new TypeError(`${name} hash must be eight lowercase hex digits`);
    if (typeof p.text !== "string") throw new TypeError(`${name} text must be a string`);
    if (seen.has(p.hash)) throw new TypeError(`duplicate ${name} hash: ${p.hash}`);
    seen.add(p.hash);
  }
  return passages;
}

/**
 * Check a parsed `condensed.json`. Returns a list of problems, empty when it is sound.
 * Options: `against` is `{ passages: [{hash, text}], sectionIds: [string] }` from the page
 * (see `extractPassages`); stale keys are reported, and with `strict` so are missing ones and
 * the writing rules (each level shorter than the one before; TL;DR at most 15 words,
 * ELI5 at most 40).
 */
export function validateCondensed(data, options = {}) {
  checkPlain(options, "options", ["against", "strict"]);
  const { against = null, strict = false } = options;
  if (typeof strict !== "boolean") throw new TypeError("strict must be a boolean");
  if (against !== null) {
    checkPlain(against, "against", ["passages", "sectionIds"]);
    if (against.passages !== undefined) checkPassages(against.passages, "against.passages");
    if (against.sectionIds !== undefined) {
      if (!Array.isArray(against.sectionIds)) throw new TypeError("against.sectionIds must be an array");
      const seen = new Set();
      for (const id of against.sectionIds) {
        if (typeof id !== "string" || !id.trim()) throw new TypeError("against.sectionIds entries must be non-blank strings");
        if (seen.has(id)) throw new TypeError(`duplicate against.sectionIds entry: ${id}`);
        seen.add(id);
      }
    }
  }
  const out = [];
  const isObj = (v) => v && typeof v === "object" && !Array.isArray(v);
  if (!isObj(data)) return ["condensed data must be a JSON object"];
  if (data.version !== undefined && data.version !== 1) out.push(`version must be 1 (got ${JSON.stringify(data.version)})`);
  if (data.levels !== undefined && !(Array.isArray(data.levels) && data.levels.every((x) => typeof x === "string")))
    out.push("levels, when present, must be an array of strings");
  const text = (where, v) => {
    if (typeof v !== "string") return out.push(`${where}: must be a string`);
    if (!v.trim()) return out.push(`${where}: is empty`);
    if (UNSAFE.test(v)) out.push(`${where}: contains a script, an event handler or a javascript: URL`);
  };

  if (!isObj(data.blocks)) out.push("blocks must be an object keyed by passage hash");
  else {
    for (const [hash, v] of Object.entries(data.blocks)) {
      if (!HEX8.test(hash)) out.push(`blocks.${hash}: key must be eight lowercase hex digits`);
      if (!Array.isArray(v) || v.length !== 3) out.push(`blocks.${hash}: must be an array of 3 strings (Concise, Terse, Caveman)`);
      else v.forEach((s, i) => text(`blocks.${hash}[${i}] (${LEVELS[i + 1]})`, s));
    }
  }
  for (const key of ["headings", "tldr", "eli5"]) {
    if (data[key] !== undefined && !isObj(data[key])) out.push(`${key} must be an object keyed by section id`);
  }
  const heads = isObj(data.headings) ? data.headings : {};
  const tldr = isObj(data.tldr) ? data.tldr : {};
  const eli5 = isObj(data.eli5) ? data.eli5 : {};
  for (const [id, v] of Object.entries(heads)) {
    if (!Array.isArray(v) || v.length !== 5) out.push(`headings.${id}: must be an array of 5 strings (levels 1 to 5)`);
    else v.forEach((s, i) => text(`headings.${id}[${i}] (${LEVELS[i + 1]})`, s));
  }
  for (const [id, v] of Object.entries(tldr)) text(`tldr.${id}`, v);
  for (const [id, v] of Object.entries(eli5)) text(`eli5.${id}`, v);
  for (const id of new Set([...Object.keys(heads), ...Object.keys(tldr), ...Object.keys(eli5)])) {
    const have = [["headings", heads], ["tldr", tldr], ["eli5", eli5]].filter(([, o]) => id in o).map(([k]) => k);
    if (have.length < 3) out.push(`section ${id}: has ${have.join(", ")} but needs headings, tldr and eli5 to fold`);
  }

  if (strict) {
    for (const [id, v] of Object.entries(tldr))
      if (typeof v === "string" && countWords(plain(v)) > 15) out.push(`tldr.${id}: ${countWords(plain(v))} words, the limit is 15`);
    for (const [id, v] of Object.entries(eli5))
      if (typeof v === "string" && countWords(plain(v)) > 40) out.push(`eli5.${id}: ${countWords(plain(v))} words, the limit is 40`);
  }
  if (against) {
    const passages = new Map((against.passages || []).map((p) => [p.hash, p]));
    const ids = new Set(against.sectionIds || []);
    if (isObj(data.blocks)) {
      for (const hash of Object.keys(data.blocks)) {
        if (!passages.has(hash)) out.push(`blocks.${hash}: no passage on the page has this hash (text edited since?)`);
      }
      if (strict) {
        for (const hash of passages.keys()) if (!(hash in data.blocks)) out.push(`passage ${hash}: no variants (it will stay as written)`);
        for (const [hash, v] of Object.entries(data.blocks)) {
          const p = passages.get(hash);
          if (!p || !Array.isArray(v) || v.length !== 3) continue;
          const counts = [countWords(p.text), ...v.map((s) => countWords(plain(s)))];
          for (let i = 1; i < 4; i++)
            if (counts[i] > counts[i - 1]) out.push(`blocks.${hash}: ${LEVELS[i]} (${counts[i]} words) is longer than ${LEVELS[i - 1]} (${counts[i - 1]} words)`);
        }
      }
    }
    for (const id of new Set([...Object.keys(heads), ...Object.keys(tldr), ...Object.keys(eli5)])) {
      if (!ids.has(id)) out.push(`section ${id}: no section on the page has this id`);
    }
    if (strict) for (const id of ids) if (!(id in tldr)) out.push(`section ${id}: no summary (it will not fold)`);
  }
  return out;
}

/**
 * Build a `condensed.json` skeleton with empty variant slots, ready to fill in.
 * `passages` are `{hash, text}` (from `extractPassages`); `sections` are `{id, title}`
 * (from `extractSections`). With `source` (default true) a `source` object carries each
 * passage's text and each section's title so a writer or an LLM can see what to condense.
 * The runtime ignores `source`; delete it before publishing if size matters.
 */
export function skeleton(passages, sections = [], options = {}) {
  checkPlain(options, "options", ["source"]);
  const { source = true } = options;
  if (typeof source !== "boolean") throw new TypeError("source must be a boolean");
  checkPassages(passages, "passages");
  if (!Array.isArray(sections)) throw new TypeError("sections must be an array");
  for (const section of sections) {
    if (!section || typeof section !== "object" || Array.isArray(section)) throw new TypeError("sections entries must be objects");
    if (typeof section.title !== "string") throw new TypeError("sections title must be a string");
  }
  const data = { version: 1, levels: LEVELS.slice(0, 4), blocks: {}, headings: {}, tldr: {}, eli5: {} };
  const src = { blocks: {}, sections: {} };
  for (const p of passages) {
    data.blocks[p.hash] = ["", "", ""];
    src.blocks[p.hash] = p.text;
  }
  const seen = new Set();
  for (const s of sections) {
    if (typeof s.id !== "string" || !s.id.trim()) {
      throw new TypeError("skeleton section id must be a non-empty string");
    }
    if (seen.has(s.id)) throw new Error(`duplicate section id: ${s.id}`);
    seen.add(s.id);
    data.headings[s.id] = ["", "", "", "", ""];
    data.tldr[s.id] = "";
    data.eli5[s.id] = "";
    src.sections[s.id] = s.title;
  }
  if (source) data.source = src;
  return data;
}

/* ------------------------------------------------------------ DOM helpers */

const DEFAULT_BLOCKS = "main :is(p, li)";
// Never condensed: code, figures, tables, forms and navigation. Matches reading-weave.js.
const DEFAULT_SKIP = "pre, code, button, label, form, figure, table, nav, aside, [data-eido-skip]";
// Added by this module itself; never passages.
const OWN = ".cx-sum, .cx-peek, .cx-ui, .cx-eli5-slot, .cx-eli5-float";
const defaultSectionId = (el) => el.id || (el.classList.contains("abstract") ? "abstract" : "");

// A falsy return means no section. A truthy return is a key in the data, so it
// must be a string with non-space content, not a number, object, or promise
// that later coerces to a key nobody wrote.
function sectionKey(sectionId, el) {
  const id = sectionId(el);
  if (!id) return "";
  if (typeof id !== "string" || !id.trim()) {
    throw new TypeError("sectionId must return a non-empty string, or a falsy value for no section");
  }
  return id;
}

// A wrong option shape fails at the call, naming the option, instead of
// returning the wrong list in silence or failing later inside the page work.
function checkExtractCall(root, options, keys) {
  if (root === undefined) root = typeof document !== "undefined" ? document : undefined;
  if (root === null || typeof root !== "object" || typeof root.querySelectorAll !== "function") {
    throw new TypeError("root must be an element or document");
  }
  if (options === undefined) return [root, {}];
  const proto = options !== null && typeof options === "object" ? Object.getPrototypeOf(options) : undefined;
  if (proto !== Object.prototype && proto !== null) {
    throw new TypeError("options must be a plain object");
  }
  for (const key of Object.keys(options)) {
    if (!keys.has(key)) throw new TypeError(`unknown option: ${key}`);
  }
  const o = options;
  if (o.minWords !== undefined && (!Number.isInteger(o.minWords) || o.minWords < 0)) {
    throw new TypeError("minWords must be an integer of at least 0");
  }
  if (o.sectionId !== undefined && typeof o.sectionId !== "function") {
    throw new TypeError("sectionId must be a function");
  }
  if (o.article !== undefined && typeof o.article !== "string") {
    throw new TypeError("article must be a string");
  }
  for (const key of ["sections", "heading"]) {
    if (o[key] !== undefined && (typeof o[key] !== "string" || !o[key].trim())) {
      throw new TypeError(`${key} must be a non-empty string`);
    }
  }
  if (o.blocks !== undefined &&
      !((typeof o.blocks === "string" && o.blocks.trim()) ||
        (o.blocks !== null && typeof o.blocks === "object" && typeof o.blocks[Symbol.iterator] === "function"))) {
    throw new TypeError("blocks must be a non-empty string or an iterable of elements");
  }
  if (o.skip !== undefined && o.skip !== false && o.skip !== null && o.skip !== "" &&
      (typeof o.skip !== "string" || !o.skip.trim())) {
    throw new TypeError("skip must be a non-empty string, or false to switch it off");
  }
  return [root, o];
}
const PASSAGE_OPTION_KEYS = new Set(["blocks", "skip", "minWords", "article", "sections", "sectionId"]);
const SECTION_OPTION_KEYS = new Set(["article", "sections", "heading", "sectionId"]);

/**
 * The passages the module would condense in `root`, with their hash and normalised text.
 * Same rule as the reading score: the elements matching `blocks`, outside `skip`, with no
 * paragraph or list item inside them, and at least `minWords` words. Run it on a page that
 * has not been condensed (no `condensed.json` yet, or at level 0), because the hash is of the
 * text as it stands. Returns `[{ el, hash, text, words, section }]`.
 */
export function extractPassages(root, options) {
  const [checkedRoot, { blocks = DEFAULT_BLOCKS, skip = DEFAULT_SKIP, minWords = 4, article = "article.paper", sections = "section", sectionId = defaultSectionId }] =
    checkExtractCall(root, options, PASSAGE_OPTION_KEYS);
  const els = typeof blocks === "string" ? [...checkedRoot.querySelectorAll(blocks)] : [...blocks];
  return els
    .filter((el) => !(skip && el.closest(skip)) && !el.closest(OWN) && !el.querySelector("p, li"))
    .map((el) => {
      const text = normalizeText(el.textContent);
      const sec = article ? el.closest(`${article} ${sections}`) : el.closest(sections);
      return { el, hash: hashText(text), text, words: countWords(text), section: sec ? sectionKey(sectionId, sec) || null : null };
    })
    .filter((p) => p.words >= minWords);
}

/** The sections that can fold: `[{ el, id, title }]`, for `skeleton`. Same options as `setupCondense`. */
export function extractSections(root, options) {
  const [checkedRoot, { article = "article.paper", sections = "section", heading = ":scope > h2", sectionId = defaultSectionId }] =
    checkExtractCall(root, options, SECTION_OPTION_KEYS);
  const sel = article ? `${article} ${sections}` : sections;
  const seen = new Set();
  return [...checkedRoot.querySelectorAll(sel)]
    .map((el) => {
      const h = el.querySelector(heading);
      const id = sectionKey(sectionId, el);
      if (!h || !id) return null;
      if (seen.has(id)) throw new Error(`duplicate section id: ${id}`);
      seen.add(id);
      return { el, id, title: normalizeText(h.textContent) };
    })
    .filter(Boolean);
}

/**
 * Fetch and parse `condensed.json`. `source` is a URL (default: `condensed.json` beside the page)
 * or a `<script type="application/json">` element holding the data, which avoids a request
 * altogether. Resolves to null when there is nothing usable. A browser still logs a failed
 * request itself, so a page that may lack the file can inline it instead. With
 * `optional: false` the promise rejects instead of resolving to null.
 */
export async function loadCondensed(source, options) {
  // A wrong call shape is a wiring mistake, not a missing file. It rejects
  // with the option named, whether or not the load itself is optional.
  if (options !== undefined) {
    const proto = options !== null && typeof options === "object" ? Object.getPrototypeOf(options) : undefined;
    if (proto !== Object.prototype && proto !== null) throw new TypeError("options must be a plain object");
    for (const key of Object.keys(options)) {
      if (key !== "optional") throw new TypeError(`unknown option: ${key}`);
    }
    if (options.optional !== undefined && typeof options.optional !== "boolean") {
      throw new TypeError("optional must be a boolean");
    }
  }
  const optional = options?.optional ?? true;
  const fromElement = source !== null && typeof source === "object" && "textContent" in source;
  if (source !== undefined && source !== null &&
      !(typeof source === "string" && source.trim()) &&
      !(typeof URL !== "undefined" && source instanceof URL) &&
      !(fromElement && typeof source.textContent === "string")) {
    throw new TypeError("source must be a non-empty string, a URL, or an element holding JSON");
  }
  try {
    let data;
    if (fromElement) data = JSON.parse(source.textContent);
    else {
      const r = await fetch(source ?? new URL("condensed.json", location.href));
      if (!r.ok) throw new Error(`condensed data: ${r.status} ${r.statusText}`);
      data = await r.json();
    }
    if (!data || typeof data !== "object" || Array.isArray(data) ||
        !data.blocks || typeof data.blocks !== "object" || Array.isArray(data.blocks)) {
      throw new Error("condensed data has no blocks");
    }
    return data;
  } catch (err) {
    if (optional) return null;
    throw err;
  }
}

/* -------------------------------------------------------------------- DOM */

let condenseLive = false; // only one condense runs at a time: mounts share the passages and the page

/**
 * Start condensing. `data` is the parsed `condensed.json`; `reading` is the handle from
 * `setupReadingWeave({ motion: false, panel: false })`. Returns `{ level, setLevel(n), reset(),
 * destroy() }`, or null when no passage on the page has variants (or a condense is already running).
 *
 * Options (defaults in brackets):
 * - `root` [document]: where to look for the article and its sections.
 * - `article` ["article.paper"]: selector for the article; its sections can fold. "" for the whole root.
 * - `sections` ["section"]: selector for foldable sections, inside `article`.
 * - `heading` [":scope > h2"]: selector for a section's heading, inside the section.
 * - `sectionId` [id, or "abstract" for class abstract]: function from a section element to its key in the data.
 * - `panel` [true]: true mounts the panel fixed bottom right; false mounts none; an Element mounts it
 *   inside that element, absolutely positioned (give the element `position: relative`).
 * - `storage` ["eido-condense"]: key prefix for what is kept in localStorage, per pathname; false keeps nothing.
 * - `eli5` [true]: false drops level 5, its buttons and the wandering button.
 * - `params` [true]: true reads `?condense=N` (open at a level) and `?attn` (debug numbers) from the URL;
 *   pass a URLSearchParams to use your own, or false to ignore the URL.
 * - `header` [".site-header"]: selector for a fixed header the module keeps content clear of.
 * - `scroller` [window]: the scrolling element, if the page does not scroll the window.
 * - `noun` ["paper"]: what the panel calls the page ("this paper notices how you read it").
 */
// The data and reading shapes setupCondense relies on. Null means there is
// nothing to mount, as loadCondensed and setupReadingWeave return it. Any
// other wrong shape is a wiring mistake, so it throws here with the field
// named instead of returning null or failing later on the page.
function checkSetupArgs(data, reading) {
  const isPlain = (v) => {
    if (!v || typeof v !== "object" || Array.isArray(v)) return false;
    const proto = Object.getPrototypeOf(v);
    return proto === Object.prototype || proto === null;
  };
  const bad = (field, want) => { throw new TypeError(`setupCondense ${field} must be ${want}`); };
  if (data !== null && data !== undefined) {
    if (!isPlain(data)) bad("data", "a plain object, or null");
    if (!isPlain(data.blocks)) bad("data.blocks", "a plain object keyed by passage hash");
    for (const [hash, v] of Object.entries(data.blocks)) {
      if (!Array.isArray(v) || v.length !== 3 || v.some((x) => typeof x !== "string")) {
        bad(`data.blocks[${JSON.stringify(hash)}]`, "an array of three strings");
      }
    }
    for (const field of ["headings", "tldr", "eli5"]) {
      if (data[field] === undefined) continue;
      if (!isPlain(data[field])) bad(`data.${field}`, "a plain object keyed by section id");
      for (const [id, v] of Object.entries(data[field])) {
        const ok = field === "headings"
          ? Array.isArray(v) && v.length === 5 && v.every((x) => typeof x === "string")
          : typeof v === "string";
        if (!ok) bad(`data.${field}[${JSON.stringify(id)}]`, field === "headings" ? "an array of five strings" : "a string");
      }
    }
  }
  if (reading !== null && reading !== undefined) {
    if (!reading || typeof reading !== "object" || Array.isArray(reading)) bad("reading", "an object, or null");
    if (!Array.isArray(reading.blocks)) bad("reading.blocks", "an array of elements");
    const seen = new Set();
    for (const el of reading.blocks) {
      if (!el || typeof el !== "object" || typeof el.textContent !== "string" || typeof el.innerHTML !== "string") {
        bad("reading.blocks entries", "elements with string textContent and innerHTML");
      }
      if (seen.has(el)) bad("reading.blocks", "free of duplicate elements");
      seen.add(el);
    }
    for (const field of ["calm", "recount"]) {
      if (reading[field] !== undefined && typeof reading[field] !== "function") bad(`reading.${field}`, "a function");
    }
    if (reading.restless !== undefined && (typeof reading.restless !== "number" || !Number.isFinite(reading.restless))) {
      bad("reading.restless", "a finite number");
    }
  }
}

const CONDENSE_OPTION_KEYS = new Set([
  "root", "article", "sections", "heading", "sectionId", "panel",
  "storage", "eli5", "params", "header", "scroller", "noun",
]);

// A wrong option shape fails at the setup call, naming the option, instead of
// mounting with a wrong value or failing later inside the page work.
function checkCondenseOptions(options) {
  if (options === undefined) return {};
  const proto = options !== null && typeof options === "object" ? Object.getPrototypeOf(options) : undefined;
  if (proto !== Object.prototype && proto !== null) {
    throw new TypeError("options must be a plain object");
  }
  for (const key of Object.keys(options)) {
    if (!CONDENSE_OPTION_KEYS.has(key)) throw new TypeError(`unknown option: ${key}`);
  }
  const o = options;
  if (o.eli5 !== undefined && typeof o.eli5 !== "boolean") {
    throw new TypeError("eli5 must be a boolean");
  }
  if (o.params !== undefined && typeof o.params !== "boolean" && !(o.params instanceof URLSearchParams)) {
    throw new TypeError("params must be a boolean or a URLSearchParams");
  }
  if (o.storage !== undefined && o.storage !== false &&
      (typeof o.storage !== "string" || !o.storage.trim())) {
    throw new TypeError("storage must be false or a non-empty string");
  }
  if (o.noun !== undefined && (typeof o.noun !== "string" || !o.noun.trim())) {
    throw new TypeError("noun must be a non-empty string");
  }
  if (o.sectionId !== undefined && typeof o.sectionId !== "function") {
    throw new TypeError("sectionId must be a function");
  }
  for (const key of ["article", "header"]) {
    if (o[key] !== undefined && typeof o[key] !== "string") {
      throw new TypeError(`${key} must be a string`);
    }
  }
  for (const key of ["sections", "heading"]) {
    if (o[key] !== undefined && (typeof o[key] !== "string" || !o[key].trim())) {
      throw new TypeError(`${key} must be a non-empty string`);
    }
  }
  const isElement = (v) => typeof Element !== "undefined" && v instanceof Element;
  if (o.root !== null && o.root !== undefined && !isElement(o.root) &&
      (typeof o.root !== "object" || typeof o.root.querySelectorAll !== "function")) {
    throw new TypeError("root must be an element or document");
  }
  if (o.scroller !== null && o.scroller !== undefined && !isElement(o.scroller)) {
    throw new TypeError("scroller must be an element");
  }
  if (o.panel !== undefined && typeof o.panel !== "boolean" && !isElement(o.panel)) {
    throw new TypeError("panel must be a boolean or an element");
  }
  return o;
}

export function setupCondense(data, reading, options) {
  options = checkCondenseOptions(options);
  checkSetupArgs(data, reading);
  if (condenseLive) return null;
  if (typeof document === "undefined" || !data || typeof data.blocks !== "object" || !reading?.blocks) return null;
  const {
    root: rootOpt = null,
    article = "article.paper",
    sections: sectionSel = "section",
    heading = ":scope > h2",
    sectionId = defaultSectionId,
    panel: panelOpt = true,
    storage = "eido-condense",
    eli5: withEli5 = true,
    params: paramsOpt = true,
    header: headerSel = ".site-header",
    scroller = null,
    noun = "paper",
  } = options;
  const root = rootOpt ?? document;

  const ac = new AbortController();
  const on = (target, type, fn, opts) => target.addEventListener(type, fn, { ...opts, signal: ac.signal });
  // Host callbacks are notices, not gates: a throw from one must not stop
  // a level change, a render, or teardown halfway through the page.
  const calmReading = (v) => { try { reading.calm?.(v); } catch { /* notice only */ } };
  const recountReading = (el) => { try { reading.recount?.(el); } catch { /* notice only */ } };
  const store = {
    get: (k) => { if (storage === false) return null; try { return localStorage.getItem(`${storage}${k}`); } catch { return null; } },
    set: (k, v) => { if (storage === false) return; try { v === null ? localStorage.removeItem(`${storage}${k}`) : localStorage.setItem(`${storage}${k}`, v); } catch { /* not kept */ } },
  };
  const htmlCount = (html) => {
    const t = document.createElement("template");
    t.innerHTML = html;
    return countWords(t.content.textContent);
  };

  /* ---------- What can change ---------- */
  // Passages: four versions each (full, concise, terse, caveman), and their own level.
  const passages = reading.blocks
    .map((el) => {
      const hash = hashText(el.textContent);
      const v = data.blocks[hash];
      if (!Array.isArray(v) || v.length !== 3) return null;
      const html = [el.innerHTML, ...v];
      return { el, hash, html, words: html.map(htmlCount), shown: 0, lv: 0, timers: [], passage: true };
    })
    .filter(Boolean);
  if (!passages.length) return null;
  condenseLive = true;
  const byEl = new Map(passages.map((p) => [p.el, p]));

  // Sections: a heading that condenses with the page, and a summary line (TL;DR, then ELI5).
  const scope = article ? [...root.querySelectorAll(article)].flatMap((a) => [...a.querySelectorAll(sectionSel)]) : [...root.querySelectorAll(sectionSel)];
  // Read every id first, so a bad return throws before any summary is inserted.
  const scopeIds = scope.map((el) => sectionKey(sectionId, el));
  const sections = scope
    .map((el, i) => {
      const id = scopeIds[i];
      const h = el.querySelector(heading);
      const heads = data.headings?.[id], tldr = data.tldr?.[id], eli5 = data.eli5?.[id];
      if (!id || !h || !Array.isArray(heads) || heads.length !== 5 || !tldr || (withEli5 && !eli5)) return null;
      const sum = document.createElement("p");
      sum.className = "cx-sum";
      sum.innerHTML = tldr;
      h.after(sum);
      el.classList.add("cx-section");
      h.classList.add("cx-head");
      const html = withEli5 ? [tldr, eli5] : [tldr];
      return {
        el, id,
        head: { el: h, html: [h.innerHTML, ...heads], shown: 0, timers: [] },
        sum: { el: sum, html, words: html.map(htmlCount), shown: 0, timers: [] },
      };
    })
    .filter(Boolean);
  const canFold = sections.length > 0;
  const top = canFold ? (withEli5 ? ELI5 : TLDR) : 3;

  const eli5Button = (cls) => `<span class="cx-eli5-wrap"><button type="button" class="${cls}" aria-describedby="${cls}-tip">ELI5</button><span class="cx-eli5-tip" id="${cls}-tip" role="tooltip">${ELI5_TIP}</span></span>`;
  // The ELI5 button at the end of the TL;DR version.
  let eliSlot = null;
  if (canFold && withEli5) {
    eliSlot = document.createElement("div");
    eliSlot.className = "cx-eli5-slot";
    eliSlot.innerHTML = eli5Button("cx-eli5");
    sections[sections.length - 1].el.after(eliSlot);
  }

  /* ---------- State ---------- */
  const params = paramsOpt === false ? new URLSearchParams() : paramsOpt instanceof URLSearchParams ? paramsOpt : new URLSearchParams(location.search);
  const debug = params.has("attn");
  const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)");
  const key = `:${location.pathname}`;
  const saved = parseStoredLevel(store.get(key));
  let level = saved.level;
  passages.forEach((p) => (p.lv = clamp(saved.lv[p.hash] | 0, 0, 3)));
  if (paramsOpt !== false && params.has("condense")) {
    level = parseInt(params.get("condense"), 10) || 0;
    passages.forEach((p) => (p.lv = clamp(level, 0, 3)));
  }
  level = clamp(level, 0, top);
  let off = store.get("-off") === "1";
  let printing = false, lastStep = -Infinity, destroyed = false;

  const save = () => {
    const lv = {};
    passages.forEach((p) => { if (p.lv) lv[p.hash] = p.lv; });
    store.set(key, level || Object.keys(lv).length ? JSON.stringify({ level, lv }) : null);
  };
  // What the page shows right now: the full text when off or printing.
  const view = () => (off || printing ? 0 : level);
  const passageView = (p) => (off || printing ? 0 : p.lv);

  /* ---------- Geometry ---------- */
  const headerBottom = () => {
    const h = headerSel ? document.querySelector(headerSel) : null;
    const s = scroller ? scroller.getBoundingClientRect().top : 0;
    return Math.max(h ? h.getBoundingClientRect().bottom : 0, s);
  };
  const bottomEdge = () => (scroller ? scroller.getBoundingClientRect().bottom : innerHeight);
  const onScreen = (el) => {
    const r = el.getBoundingClientRect();
    return r.bottom > headerBottom() - 40 && r.top < bottomEdge() + 40;
  };
  const scrollTarget = scroller || window;

  /* ---------- Swapping the text ---------- */
  // Words are wrapped with their trailing space, so a word that shrinks away takes its space with it.
  function wrapWords(rootEl) {
    const walker = document.createTreeWalker(rootEl, NodeFilter.SHOW_TEXT);
    const nodes = [];
    while (walker.nextNode()) nodes.push(walker.currentNode);
    const spans = [];
    for (const node of nodes) {
      if (!node.textContent.trim() || node.parentElement.closest("math, svg")) continue;
      const frag = document.createDocumentFragment();
      const lead = node.textContent.match(/^\s*/)[0];
      if (lead) frag.append(lead);
      for (const tok of node.textContent.slice(lead.length).match(/\S+\s*/g) || []) {
        const s = document.createElement("span");
        s.className = "cx-w";
        s.textContent = tok;
        frag.append(s);
        spans.push(s);
      }
      node.replaceWith(frag);
    }
    return spans;
  }

  function settle(it, to) {
    it.timers.forEach(clearTimeout);
    it.timers = [];
    it.el.innerHTML = it.html[to];
    it.el.classList.remove("cx-editing");
    it.shown = to;
    if (it.passage) {
      it.el.classList.toggle("cx-condensed", to > 0);
      it.el.dataset.cx = LEVELS[to];
      recountReading(it.el);
    }
  }

  // Like an editor's pen: words that go are struck through and close up, then new words are written in.
  function morph(it, to, delay) {
    settle(it, it.shown);
    const tmp = document.createElement(it.el.tagName);
    tmp.innerHTML = it.html[to];
    const oldW = wrapWords(it.el), newW = wrapWords(tmp);
    const [keepOld, keepNew] = keepers(oldW.map((s) => wordKey(s.textContent)), newW.map((s) => wordKey(s.textContent)));
    const going = oldW.filter((_, i) => !keepOld.has(i));
    const coming = newW.filter((_, i) => !keepNew.has(i));
    it.el.classList.add("cx-editing");
    const at = (ms, fn) => it.timers.push(setTimeout(fn, delay + ms));
    at(0, () => going.forEach((s) => s.classList.add("cx-strike")));
    at(380, () => {
      going.forEach((s) => { s.style.maxWidth = `${s.offsetWidth}px`; s.classList.add("cx-box"); });
      void it.el.offsetWidth;
      going.forEach((s) => s.classList.add("cx-gone"));
    });
    at(900, () => {
      it.el.replaceChildren(...tmp.childNodes);
      coming.forEach((s) => s.classList.add("cx-box"));
      const widths = coming.map((s) => s.offsetWidth);
      coming.forEach((s) => s.classList.add("cx-gone", "cx-new"));
      void it.el.offsetWidth;
      coming.forEach((s, i) => { s.style.maxWidth = `${widths[i]}px`; s.classList.remove("cx-gone"); });
    });
    at(1500, () => coming.forEach((s) => s.classList.add("cx-inked")));
    at(2600, () => settle(it, to));
  }

  const html = document.documentElement;
  let foldTimer = 0, anchorTimer = 0;
  // Bring every passage, heading and summary to what the page should show.
  function render(animate) {
    animate = animate && !reducedMotion.matches && !printing;
    const v = view();
    const fold = v >= TLDR;
    const wasFolded = html.classList.contains("cx-folded");
    // Keep what is at the top of the screen where it is while everything above changes length.
    const hb = headerBottom();
    const anchorList = fold !== wasFolded ? sections.map((s) => s.head.el) : passages.map((p) => p.el);
    const anchor = anchorList.find((el) => el.getBoundingClientRect().bottom > hb);
    const before = anchor?.getBoundingClientRect().top ?? 0;
    html.style.overflowAnchor = "none";

    const jobs = [];
    for (const p of passages) {
      const to = passageView(p);
      if (p.shown !== to || p.timers.length) jobs.push([p, to]);
    }
    for (const s of sections) {
      if (s.head.shown !== v || s.head.timers.length) jobs.push([s.head, v]);
      const to = v === ELI5 ? 1 : 0;
      if (s.sum.shown !== to || s.sum.timers.length) jobs.push([s.sum, to]);
    }
    // Folding to one line per section, or back: a quick fade, then the new layout settles in.
    if (fold !== wasFolded) {
      html.classList.toggle("cx-folded", fold);
      if (animate) {
        html.classList.remove("cx-unfolding");
        void html.offsetWidth;
        html.classList.add("cx-unfolding");
        clearTimeout(foldTimer);
        foldTimer = setTimeout(() => html.classList.remove("cx-unfolding"), 700);
      }
    }
    let n = 0;
    for (const [it, to] of jobs) {
      // Inside folded sections, passages are hidden: no need to animate them.
      const hidden = fold && it.passage;
      if (animate && !hidden && onScreen(it.el)) morph(it, to, 90 * n++);
      else settle(it, to);
    }
    if (anchor) {
      const after = anchor.getBoundingClientRect().top;
      // If the anchor would end up above the screen, bring its heading into view instead.
      const target = before < hb && fold !== wasFolded ? hb + 16 : before;
      scrollTarget.scrollBy({ top: after - target, behavior: "instant" });
    }
    cancelAnimationFrame(anchorTimer);
    anchorTimer = requestAnimationFrame(() => (html.style.overflowAnchor = ""));
    html.dataset.condense = String(v);
  }

  // Squeeze, choose or restore. auto: only passages not yet read condense.
  function setLevel(to, why) {
    to = clamp(to, 0, top);
    if (to === level) return;
    level = to;
    if (why === "auto") {
      if (to <= 3) passages.forEach((p) => { if (!p.el.classList.contains("attn-read")) p.lv = Math.max(p.lv, to); });
    } else {
      passages.forEach((p) => (p.lv = Math.min(to, 3)));
    }
    save();
    render(true);
    if (to !== TLDR) wander.stop();
    ui.announce(why);
  }

  // Printing and saving always use the full text.
  on(window, "beforeprint", () => { printing = true; render(false); });
  on(window, "afterprint", () => { printing = false; render(false); });

  /* ---------- Peek: press and hold a condensed passage to read it in full ---------- */
  const peek = (() => {
    const card = document.createElement("div");
    card.className = "cx-peek";
    card.setAttribute("role", "note");
    card.hidden = true;
    document.body.append(card);
    let hold = null, open = null;
    const close = () => {
      clearTimeout(hold?.timer);
      hold = null;
      if (!open) return;
      open.el.classList.remove("cx-peeking");
      open = null;
      card.hidden = true;
    };
    const show = (p) => {
      open = p;
      p.el.classList.add("cx-peeking");
      getSelection()?.removeAllRanges();
      card.innerHTML = `<span class="cx-peek-label">As written</span>${p.html[0]}`;
      card.hidden = false;
      const r = p.el.getBoundingClientRect();
      const w = Math.min(r.width + 24, innerWidth - 24);
      card.style.width = `${w}px`;
      card.style.left = `${clamp(r.left - 12, 12, innerWidth - w - 12)}px`;
      const h = card.offsetHeight;
      // Above the passage if there is room, otherwise below it.
      const y = r.top - h - 10 > headerBottom() ? r.top - h - 10 : Math.min(r.bottom + 10, innerHeight - h - 12);
      card.style.top = `${Math.max(headerBottom() + 8, y)}px`;
    };
    on(window, "pointerdown", (ev) => {
      if (ev.button !== 0) return;
      const el = ev.target.closest?.(".cx-condensed");
      const p = el && byEl.get(el);
      if (!p || ev.target.closest("a, button") || p.shown === 0) return;
      hold = { p, x: ev.clientX, y: ev.clientY, timer: setTimeout(() => show(p), PEEK_HOLD) };
    });
    on(window, "pointermove", (ev) => {
      if (hold && !open && Math.hypot(ev.clientX - hold.x, ev.clientY - hold.y) > 8) close();
    }, { passive: true });
    on(window, "pointerup", close);
    on(window, "pointercancel", close);
    on(window, "scroll", close, { passive: true });
    if (scroller) on(scroller, "scroll", close, { passive: true });
    on(window, "contextmenu", (ev) => { if (open || hold) ev.preventDefault(); });
    return { close, destroy() { close(); card.remove(); } };
  })();

  /* ---------- The wandering ELI5 button ----------
     At TL;DR, still skimming: a floating copy of the button follows the cursor,
     lazily, and stops when the cursor stops or comes close, so it can be clicked. */
  const wander = (() => {
    if (!withEli5) return { get on() { return false; }, start() {}, stop() {}, destroy() {} };
    const wrap = document.createElement("div");
    wrap.className = "cx-eli5-float";
    wrap.innerHTML = eli5Button("cx-eli5-f");
    wrap.hidden = true;
    document.body.append(wrap);
    const fine = window.matchMedia("(pointer: fine)");
    let running = false, x = 0, y = 0, cx = -1, cy = -1, moved = 0, raf = 0, last = 0, shown = "";
    // Button size and header bottom, read once and kept until the loop
    // wakes from rest or the window resizes. The header is fixed, so its
    // bottom does not move on scroll. Reading them every trailing frame
    // forced layout work for values that had not changed.
    let size = null;
    // The loop rests when the button rests. Pointer move and resize wake it.
    const kick = () => { if (running && !raf) { size = null; raf = requestAnimationFrame(frame); } };
    on(window, "pointermove", (ev) => {
      if (ev.pointerType !== "mouse") return;
      cx = ev.clientX; cy = ev.clientY; moved = performance.now();
      kick();
    }, { passive: true });
    on(window, "resize", () => { size = null; kick(); });
    function frame(t) {
      raf = 0;
      if (!running) return;
      const dt = last ? Math.min(0.05, (t - last) / 1000) : 0.016;
      last = t;
      if (!size) size = { w: wrap.offsetWidth, h: wrap.offsetHeight, hb: headerBottom() };
      const { w, h, hb } = size;
      let trailing = false;
      if (fine.matches && cx >= 0) {
        const near = Math.hypot(cx - (x + w / 2), cy - (y + h / 2)) < 70;
        const busy = performance.now() - moved < 250;
        if (busy && !near) {
          trailing = true;
          // Trail the cursor, a little behind and to the side, with a lazy wobble.
          const tx = cx + 26 + Math.sin(t / 340) * 10, ty = cy + 20 + Math.cos(t / 410) * 8;
          const k = 1 - Math.exp(-dt * 3.2);
          x += (tx - x) * k;
          y += (ty - y) * k;
        }
      }
      x = clamp(x, 8, innerWidth - w - 8);
      y = clamp(y, hb + 8, innerHeight - h - 8);
      const transform = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px)`;
      if (transform !== shown) { shown = transform; wrap.style.transform = transform; }
      if (trailing) raf = requestAnimationFrame(frame);
      else last = 0; // waking later starts with an ordinary frame, not a jump
    }
    return {
      get on() { return running; },
      start() {
        if (running || reducedMotion.matches) return;
        running = true;
        size = null;
        wrap.hidden = false;
        html.classList.add("cx-wandering");
        // Start near the cursor, or above the panel on touch screens.
        x = cx >= 0 && fine.matches ? cx + 40 : innerWidth / 2 - 40;
        y = cy >= 0 && fine.matches ? cy + 30 : innerHeight - 260;
        last = 0;
        if (!raf) raf = requestAnimationFrame(frame);
      },
      stop() {
        running = false;
        cancelAnimationFrame(raf);
        raf = 0;
        wrap.hidden = true;
        html.classList.remove("cx-wandering");
      },
      destroy() { this.stop(); cancelAnimationFrame(raf); wrap.remove(); },
    };
  })();
  // Reduced motion turned on mid-wander stops the button, as it stops the weave.
  on(reducedMotion, "change", () => { if (reducedMotion.matches) wander.stop(); });
  on(window, "click", (ev) => {
    if (ev.target.closest?.(".cx-eli5, .cx-eli5-f")) {
      calmReading(0);
      setLevel(ELI5, "eli5");
    }
  });

  /* ---------- The panel ---------- */
  const ui = panelOpt === false ? headless() : buildPanel();

  // Without a panel: no controls, but the same switching on and off.
  function headless() {
    return {
      announce() {},
      update() {},
      setMin() {},
      setOff(o, show = true) {
        off = o;
        html.classList.toggle("cx-off", o);
        if (o) { wander.stop(); peek.close(); }
        if (show) render(true);
      },
      destroy() {},
    };
  }

  function buildPanel() {
    const icon = {
      help: '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M9.6 9.3a2.5 2.5 0 1 1 3.4 2.3c-.7.3-1 .8-1 1.5v.6"/><circle cx="12" cy="16.9" r=".6" fill="currentColor"/></svg>',
      min: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 12h12"/></svg>',
      close: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 7l10 10M17 7L7 17"/></svg>',
      mark: '<svg viewBox="0 0 32 32" aria-hidden="true"><rect x="1" y="1" width="30" height="30" rx="8" fill="none" stroke="currentColor" stroke-width="1.5" opacity=".55"/><g fill="none" stroke="currentColor" stroke-width="3.2" stroke-linecap="round"><path d="M11 6v20M21 6v20"/><path d="M6 11h3.2M12.8 11h6.4M22.8 11H26" stroke="var(--eido-accent)"/><path d="M6 21h16M24.4 21H26"/></g></svg>',
    };
    const embedded = typeof Element !== "undefined" && panelOpt instanceof Element;
    const box = document.createElement("div");
    box.className = `attn-ui cx-ui${embedded ? " cx-ui-embedded" : ""}`;
    box.innerHTML = `
      <div class="attn-pop" role="dialog" aria-modal="false" aria-labelledby="cx-pop-title" hidden>
        <button class="attn-icon attn-pop-close" type="button" aria-label="Close">${icon.close}</button>
        <div class="attn-pop-body">
          <h2 id="cx-pop-title">Condensing prose</h2>
          <p>This <span class="cx-noun"></span> notices how you read it. Read at a steady pace and it stays as written.</p>
          <p>Skim, scrolling past passages faster than they can be read, and the writing condenses to match: concise prose, then terse notes, then caveman, then one line per section. Only passages you have not read condense; the ones you read stay as they were.${withEli5 ? " Keep skimming even then, and an offer of a simpler explanation comes looking for you." : ""}</p>
          <p>It only ever condenses. Calm reading does not bring the words back; you do, by picking a level on the panel or pressing <em>Back to full prose</em>. Your level is remembered for this <span class="cx-noun"></span> on this device.</p>
          <h3>Reading a condensed passage</h3>
          <p>Condensed passages end with <span class="attn-kbd">≈</span>. Press and hold one to see it as written.</p>
          <p>Every level is written ahead of time and checked against the <span class="cx-noun"></span>. The full text is the one to cite, and it is the one that prints. Reading is measured in your browser and nothing is sent anywhere.</p>
          <p class="attn-pop-foot">To stop it, press <span class="attn-kbd" aria-label="the close button">×</span> on the panel.</p>
        </div>
      </div>
      <section class="attn-panel" aria-label="Condensing prose">
        <div class="attn-head">
          <span class="attn-title">Condensing prose</span>
          <button class="attn-icon attn-help" type="button" aria-label="What is this?">${icon.help}</button>
          <button class="attn-icon attn-min" type="button" aria-label="Minimise">${icon.min}</button>
          <span class="attn-x-wrap">
            <button class="attn-icon attn-x" type="button" aria-describedby="cx-x-tip">${icon.close}</button>
            <span class="attn-tip" id="cx-x-tip" role="tooltip">Stops condensing</span>
          </span>
        </div>
        <div class="cx-ladder" role="group" aria-label="Prose level">
          ${SHORT.slice(0, top + 1).map((s, i) => `<button type="button" class="cx-rung${i === ELI5 ? " cx-rung-eli5" : ""}" data-level="${i}" title="${i === ELI5 ? ELI5_TIP : LEVELS[i]}">${s}</button>`).join("")}
        </div>
        <p class="attn-status cx-status" aria-live="polite"></p>
        <div class="attn-meter cx-meter" aria-hidden="true"><span></span></div>
        <dl class="attn-stats">
          <div><dt>Words</dt><dd class="cx-words"></dd></div>
          <div><dt>Reading</dt><dd class="cx-time"></dd></div>
        </dl>
        <p class="cx-map" hidden></p>
        <button class="attn-on cx-restore" type="button" hidden>Back to full prose</button>
        <button class="attn-on cx-on" type="button" hidden>Turn condensing back on</button>
        <pre class="attn-debug" ${debug ? "" : "hidden"}></pre>
      </section>
      <button class="attn-dock" type="button" aria-label="Show the condensing prose panel" hidden>
        ${icon.mark}
        <span class="cx-badge" aria-hidden="true" hidden></span>
      </button>`;
    // The noun comes from the caller, so it goes in as text, never as HTML.
    box.querySelectorAll(".cx-noun").forEach((el) => { el.textContent = noun; });
    (embedded ? panelOpt : document.body).append(box);
    const $ = (s) => box.querySelector(s);
    const panel = $(".attn-panel"), dock = $(".attn-dock"), pop = $(".attn-pop"), badge = $(".cx-badge");
    const rungs = [...box.querySelectorAll(".cx-rung")];
    const status = $(".cx-status"), fill = $(".cx-meter span"), wordsOut = $(".cx-words"), timeOut = $(".cx-time");
    const restore = $(".cx-restore"), onBtn = $(".cx-on"), xBtn = $(".attn-x"), dbg = $(".attn-debug"), map = $(".cx-map");
    let minimised = store.get("-min") === "1";

    // Each level describes itself in its own voice.
    const VOICE = [
      "As written. Skim, and it condenses.",
      "Concise. You were skimming, so the page trimmed itself.",
      "Terse. Skim more → fewer words. Grammar optional.",
      "Caveman. You skim. Page shrink. Press button, get big words back.",
      withEli5 ? "TL;DR. One line per section. Still lost? There’s help at the end." : "TL;DR. One line per section.",
      `Explained simply. The full ${noun} is one tap away whenever you want it.`,
    ];
    const SQUEEZED = [
      "Back to the full text.",
      "Skimming detected: unread passages condensed to concise prose.",
      "Still skimming: unread passages condensed to terse notes.",
      "Still skim. Now caveman.",
      "Skimmed the caveman. One line per section now.",
      "Explained simply.",
    ];

    const setMin = (m, write = true) => {
      if (m === minimised && panel.hidden === m && dock.hidden === !m) return;
      minimised = m;
      if (write) store.set("-min", m ? "1" : null);
      panel.hidden = m;
      dock.hidden = !m;
      if (m) pop.hidden = true;
    };
    const setOff = (o, show = true, write = true) => {
      off = o;
      if (write) store.set("-off", o ? "1" : null);
      html.classList.toggle("cx-off", o);
      xBtn.hidden = o;
      onBtn.hidden = !o;
      if (o) { pop.hidden = true; wander.stop(); peek.close(); }
      if (show) render(true);
      update();
    };

    rungs.forEach((b) => on(b, "click", () => choose(+b.dataset.level)));
    on(restore, "click", () => { calmReading(0); setLevel(0, "chosen"); rungs[0].focus({ preventScroll: true }); });
    on($(".attn-help"), "click", () => {
      pop.hidden = !pop.hidden;
      if (!pop.hidden) $(".attn-pop-close").focus({ preventScroll: true });
    });
    on($(".attn-pop-close"), "click", () => (pop.hidden = true));
    on(window, "keydown", (ev) => { if (ev.key === "Escape") { pop.hidden = true; peek.close(); } });
    on($(".attn-min"), "click", () => setMin(true));
    on(dock, "click", () => { setMin(false); $(".attn-min").focus({ preventScroll: true }); });
    on(xBtn, "click", () => { setOff(true); onBtn.focus({ preventScroll: true }); });
    on(onBtn, "click", () => setOff(false));

    const fmt = (n) => n.toLocaleString("en-GB");
    const full = passages.reduce((s, p) => s + p.words[0], 0);
    const shownWords = () => {
      const v = view();
      if (v >= TLDR) return sections.reduce((s, x) => s + x.sum.words[v === ELI5 ? 1 : 0], 0);
      return passages.reduce((s, p) => s + p.words[passageView(p)], 0);
    };
    let lastStatus = "", flash = -Infinity;
    // Last values written to the panel, so a tick that changes nothing writes nothing.
    let lastView = -1, lastFill = "", lastWords = "", lastTime = "", lastMap = "", lastBadge = "", lastDebug = "";
    function announce(why) {
      if (why === "auto" || why === "eli5") {
        status.textContent = lastStatus = SQUEEZED[level];
        flash = performance.now();
        box.classList.remove("cx-squeezed");
        void box.offsetWidth;
        box.classList.add("cx-squeezed");
      }
      update();
    }
    function update() {
      const v = view();
      if (v !== lastView) {
        lastView = v;
        rungs.forEach((b, i) => {
          b.setAttribute("aria-pressed", String(i === v));
          b.classList.toggle("cx-past", i < v);
        });
      }
      const s = off ? "Condensing is off. The page stays as written." : performance.now() - flash < 4000 ? lastStatus : VOICE[level];
      if (s !== lastStatus) { status.textContent = s; lastStatus = s; }
      const r = reading.restless ?? 0;
      const fillValue = `scaleX(${meterFill(r, level, { canFold, off, wandering: wander.on, eli5: withEli5 }).toFixed(3)})`;
      if (fillValue !== lastFill) { lastFill = fillValue; fill.style.transform = fillValue; }
      const now = shownWords();
      const words = v ? `${fmt(now)} of ${fmt(full)}` : fmt(full);
      if (words !== lastWords) { lastWords = words; wordsOut.textContent = words; }
      const time = `${Math.max(1, Math.round(now / WPM))} min`;
      if (time !== lastTime) { lastTime = time; timeOut.textContent = time; }
      // The map of how you read: passages kept as written because you read them.
      const kept = passages.filter((p) => p.lv < level && level <= 3).length;
      const mapHidden = !kept || off;
      if (map.hidden !== mapHidden) map.hidden = mapHidden;
      const mapText = kept ? `${kept} passage${kept === 1 ? "" : "s"} you read ${kept === 1 ? "stays" : "stay"} as ${kept === 1 ? "it was" : "they were"}.` : "";
      if (mapText !== lastMap) { lastMap = mapText; if (kept) map.textContent = mapText; }
      const restoreHidden = off || !level;
      if (restore.hidden !== restoreHidden) restore.hidden = restoreHidden;
      if (badge.hidden !== !v) badge.hidden = !v;
      const badgeText = v ? ["", "1", "2", "3", "1L", "5"][v] : "";
      if (badgeText !== lastBadge) { lastBadge = badgeText; badge.textContent = badgeText; }
      if (debug) {
        const debugText = [
          `restless ${r.toFixed(2)}  level ${level}${off ? " (off)" : ""}`,
          `next at  ${level < TLDR ? STEP_AT[level] : level === TLDR ? `wander ${WANDER_AT}` : "-"}`,
          `passages ${passages.length}, sections ${sections.length}, wander ${wander.on}`,
        ].join("\n");
        if (debugText !== lastDebug) { lastDebug = debugText; dbg.textContent = debugText; }
      }
    }
    setMin(minimised);
    return { announce, update, setOff, setMin, destroy() { box.remove(); } };
  }

  // A level picked by the reader (a rung, or the handle): turns condensing back on if it was off.
  function choose(to) {
    if (destroyed) return;
    if (!Number.isInteger(to)) throw new TypeError("setLevel level must be an integer");
    to = clamp(to, 0, top);
    if (off) ui.setOff(false, false);
    calmReading(to ? SPENT : 0);
    setLevel(to, "chosen");
    if (to === level) render(true); // e.g. turned back on at the same level
  }

  // Another tab shares the stored level, off, and minimised choices. Apply
  // its change here, writing nothing back, so tabs cannot bounce storage
  // events between them. A cleared store reads as the first visit defaults.
  if (storage !== false) on(window, "storage", (ev) => {
    if (ev.storageArea !== localStorage) return;
    if (ev.key === null || ev.key === `${storage}-off`) {
      const next = ev.key !== null && ev.newValue === "1";
      if (next !== off) ui.setOff(next, true, false);
    }
    if (ev.key === null || ev.key === `${storage}-min`) {
      ui.setMin(ev.key !== null && ev.newValue === "1", false);
    }
    if (ev.key === null || ev.key === `${storage}${key}`) {
      const next = parseStoredLevel(ev.key === null ? null : ev.newValue);
      const to = clamp(next.level, 0, top);
      let changed = to !== level;
      passages.forEach((p) => {
        const lv = clamp(next.lv[p.hash] | 0, 0, 3);
        if (lv !== p.lv) { p.lv = lv; changed = true; }
      });
      if (!changed) return;
      level = to;
      lastStep = performance.now();
      if (level !== TLDR) wander.stop();
      peek.close();
      render(false);
      ui.update();
    }
  });

  /* ---------- The ratchet ---------- */
  ui.setOff(off, false);
  render(false);
  ui.update();
  const timer = setInterval(() => {
    if (document.hidden) return; // the reading score does not move while hidden
    if (!off) {
      const r = reading.restless ?? 0;
      const to = nextLevel(r, level, performance.now() - lastStep, { canFold });
      if (to !== null) {
        lastStep = performance.now();
        calmReading(SPENT); // the squeeze spends the pressure that caused it
        setLevel(to, "auto");
      } else if (withEli5 && shouldWander(r, level) && !wander.on) {
        wander.start();
      }
      ui.update();
    }
  }, 200);

  return {
    get level() { return level; },
    /** Pick a level as the reader would from the panel. Every passage goes to min(n, 3). */
    setLevel: choose,
    /** Back to the full text; the score is calmed too. */
    reset() { choose(0); },
    /** Stop, remove everything this module added and put the original text back. */
    destroy() {
      if (destroyed) return;
      destroyed = true;
      condenseLive = false;
      clearInterval(timer);
      clearTimeout(foldTimer);
      cancelAnimationFrame(anchorTimer);
      ac.abort();
      peek.destroy();
      wander.destroy();
      ui.destroy();
      for (const p of passages) {
        p.timers.forEach(clearTimeout);
        p.el.innerHTML = p.html[0];
        p.el.classList.remove("cx-condensed", "cx-editing", "cx-peeking");
        delete p.el.dataset.cx;
        recountReading(p.el);
      }
      for (const s of sections) {
        s.head.timers.forEach(clearTimeout);
        s.head.el.innerHTML = s.head.html[0];
        s.head.el.classList.remove("cx-head");
        s.sum.el.remove();
        s.el.classList.remove("cx-section");
      }
      eliSlot?.remove();
      html.classList.remove("cx-folded", "cx-unfolding", "cx-wandering", "cx-off");
      html.style.overflowAnchor = "";
      delete html.dataset.condense;
    },
  };
}
