import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import {
  WEAVE, clamp01, smoothstep, countWords, isReadable, dwellNeeded, readReward, skipPenalty,
  scrollSample, cursorSample, scoreStep, decayScrollSpeed, decayCursor, isSteady, statusFor, shouldWarn,
  makeWave, advanceWave, waveField, waveCap, motionLevels, wordDisplacement, linkOffset, attention,
  setupReadingWeave,
} from "../src/reading-weave.js";

const seq = (...v) => { let i = 0; return () => v[i++ % v.length]; };
const quiet = { scrollSpeed: 0, flips: 0, sinceScrollMs: 1e4, jolt: 0, reading: false };

test("importing and calling setup in Node does nothing and does not throw", () => {
  assert.deepEqual(attention, { restless: 0, reading: false });
  assert.equal(setupReadingWeave(), null);
});

test("clamp01 and smoothstep stay in range", () => {
  assert.equal(clamp01(-3), 0);
  assert.equal(clamp01(7), 1);
  assert.equal(smoothstep(0.2, 0.8, 0), 0);
  assert.equal(smoothstep(0.2, 0.8, 1), 1);
  assert.ok(Math.abs(smoothstep(0, 1, 0.5) - 0.5) < 1e-12);
});

test("short blocks are ineligible; reading time has a floor", () => {
  assert.equal(countWords("  one two\nthree  "), 3);
  assert.equal(isReadable(3), false);
  assert.equal(isReadable(4), true);
  assert.equal(dwellNeeded(5), 1.2);
  assert.equal(dwellNeeded(100), 10);
  assert.equal(dwellNeeded(100, 5), 20);
});

test("skipping raises the score, more for more words, less the second time, capped", () => {
  assert.ok(skipPenalty(40) > 0);
  assert.ok(skipPenalty(80) > skipPenalty(40));
  assert.ok(skipPenalty(60, true) < skipPenalty(60, false));
  assert.equal(skipPenalty(5000), 0.2);
  assert.ok(skipPenalty(60) > 0 && skipPenalty(60) <= 0.2);
});

test("reading lowers the score more for longer passages", () => {
  assert.ok(readReward(150) > readReward(30));
  assert.ok(readReward(30) > 0.06);
});

test("a fast scroll sample is a long jump; a quick reversal is a flip", () => {
  const jump = scrollSample(0, 3000, 100, 800, 0);
  assert.ok(jump.jump);
  assert.ok(jump.v > 2000);
  const flip = scrollSample(0, -50, 100, 800, 1);
  assert.ok(flip.flip);
  assert.equal(flip.dir, -1);
  const slow = scrollSample(0, 10, 100, 800, 1);
  assert.ok(!slow.jump && !slow.flip);
});

test("a jerky cursor builds jolt; a steady one does not", () => {
  const mk = () => ({ x: 0, y: 0, t: 0, heading: 0, omega: 0, speed: 0, jolt: 0, still: 0, has: false });
  const steady = mk();
  for (let i = 0; i <= 20; i++) cursorSample(steady, i * 12, 0, i * 16);
  const jerky = mk();
  for (let i = 0; i <= 20; i++) cursorSample(jerky, i * 40, (i % 2 ? 1 : -1) * 40, i * 16);
  assert.ok(jerky.jolt > steady.jolt);
  assert.ok(jerky.speed > steady.speed);
});

test("score rises with fast scrolling, flips and a jerky cursor", () => {
  const base = 0.2;
  assert.ok(scoreStep(base, { ...quiet, scrollSpeed: 3000 }, 0.1) > base);
  assert.ok(scoreStep(base, { ...quiet, flips: 3, sinceScrollMs: 100 }, 0.1) > base);
  assert.ok(scoreStep(base, { ...quiet, jolt: 1 }, 0.1) > base);
  // flips that are over (scroll stopped long ago) do not count
  assert.ok(scoreStep(base, { ...quiet, flips: 3, sinceScrollMs: 900 }, 0.1) < base);
});

test("score decays toward calm, faster while reading", () => {
  let idle = 0.8, reading = 0.8;
  for (let i = 0; i < 200; i++) {
    idle = scoreStep(idle, quiet, 0.05);
    reading = scoreStep(reading, { ...quiet, reading: true }, 0.05);
  }
  assert.ok(reading < idle && idle < 0.8);
  assert.ok(Math.abs(reading - 0.3) < 1e-6, "reading recovers 0.05 a second, so ten seconds is half the scale");
});

test("score always stays in [0, 1]", () => {
  let r = 0.5;
  for (let i = 0; i < 500; i++) {
    r = scoreStep(r, { scrollSpeed: 9000, flips: 9, sinceScrollMs: 0, jolt: 1, reading: false }, 0.05);
    assert.ok(r >= 0 && r <= 1);
  }
  assert.ok(r > 0.99);
  for (let i = 0; i < 5000; i++) r = scoreStep(r, { ...quiet, reading: true }, 0.05);
  assert.equal(r, 0);
  assert.equal(scoreStep(5, quiet, 0.05) <= 1, true);
});

test("signals decay over time", () => {
  assert.ok(decayScrollSpeed(1000, 0.1, 0) < 1000);
  assert.ok(decayScrollSpeed(1000, 0.1, 500) < decayScrollSpeed(1000, 0.1, 0));
  assert.ok(decayCursor(1, 0.3) < 0.4);
  assert.ok(isSteady(100, 0.1));
  assert.ok(!isSteady(WEAVE.steadyScroll, 0));
  assert.ok(!isSteady(0, WEAVE.steadyJolt));
});

test("panel copy and the warning button follow the score", () => {
  assert.equal(statusFor(0, false), "Calm.");
  assert.equal(statusFor(0, true), "Reading steadily.");
  assert.equal(statusFor(0.4, true), "Skimming detected.");
  assert.equal(statusFor(0.8, true), "Rushing. The page is pushing back.");
  assert.match(statusFor(0.8, true, true), /off/);
  assert.equal(shouldWarn(0.3, false), false);
  assert.equal(shouldWarn(0.3, true), true);
  assert.equal(shouldWarn(0.9, true, true), false);
});

test("what the score drives, range by range", () => {
  const calm = motionLevels(0.05);
  assert.ok(!calm.split && calm.amp === 0 && calm.drift === 0 && calm.blur === 0 && calm.seedRate === 0);
  const mid = motionLevels(0.5);
  assert.ok(mid.split && mid.amp > 0 && mid.dim > 0 && mid.blur === 0 && mid.drift === 0);
  const hot = motionLevels(1);
  assert.equal(hot.amp, WEAVE.wordAmp);
  assert.equal(hot.tilt, WEAVE.wordTilt);
  assert.ok(Math.abs(hot.blur - 1.4) < 1e-12 && hot.drift === 14 && hot.evade === 26);
});

test("a wave grows, fades and dies; its cap grows with the score", () => {
  const v = makeWave(0, 0, 1, 0.5, seq(0.5));
  assert.ok(v.lambda > 0 && v.len > v.lambda);
  let alive = true, n = 0;
  while (alive && n++ < 1000) alive = advanceWave(v, 0.05);
  assert.ok(!alive && v.age > v.life);
  assert.ok(waveCap(1) > waveCap(0));
});

test("wave field and word displacement are capped however many waves overlap", () => {
  const waves = [];
  for (let i = 0; i < 40; i++) {
    const w = makeWave(0, 0, 1, 1, seq(0.3, 0.7, 0.1));
    w.r0 = 400; w.age = 1; w.fade = 1; w.phase = 0;
    waves.push(w);
  }
  let max = 0;
  for (let x = 0; x < 900; x += 7) max = Math.max(max, Math.abs(waveField(x, 0, waves, 0.9, 1.2)));
  assert.ok(max <= WEAVE.fieldLimit);
  const lv = motionLevels(1);
  for (const f of [-50, -1, 0, 0.4, 1, 50]) {
    const d = wordDisplacement(f, lv);
    assert.ok(Math.abs(d.dy) <= WEAVE.wordAmp && Math.abs(d.rot) <= WEAVE.wordTilt);
    assert.ok(d.opacity >= 1 - lv.dim - 1e-12 && d.opacity <= 1);
  }
});

test("links drift only at high scores, are capped, and settle when the cursor is still", () => {
  const input = { fx: 1, fy: 1, dx: 5, dy: 0, dist: 5, still: 0, speed: 1 };
  assert.deepEqual(linkOffset(input, motionLevels(0.3)), [0, 0]);
  const moving = linkOffset(input, motionLevels(1));
  assert.ok(Math.hypot(...moving) <= WEAVE.linkMax + 1e-9);
  assert.ok(moving[0] > 14, "pushed away from the cursor on the right");
  const settled = linkOffset({ ...input, still: 2 }, motionLevels(1));
  assert.ok(Math.hypot(...settled) < Math.hypot(...moving) * 0.3);
});

test("the frame loop rests while the effects are off and wakes when they return", () => {
  const src = readFileSync(new URL("../src/reading-weave.js", import.meta.url), "utf8");
  // The loop state is declared before the panel, so setOff can rest or wake it.
  assert.ok(src.indexOf("let last = 0, raf = 0") < src.indexOf("const setOff"));
  // Switching off cancels the pending frame; switching on wakes the loop.
  assert.match(src, /if \(v\) stopLoop\(\); else wakeLoop\(\);/);
  assert.match(src, /function stopLoop\(\) \{\s+cancelAnimationFrame\(raf\);\s+raf = 0;\s+last = 0;\s+\}/);
  // Waking refuses while off or destroyed, never double-schedules, and resets
  // the step clock so time spent off is not credited as reading.
  assert.match(src, /function wakeLoop\(\) \{\s+if \(dead \|\| off \|\| raf\) return;\s+last = 0;\s+raf = requestAnimationFrame\(frame\);\s+\}/);
  // A frame that runs while off schedules nothing after it.
  assert.match(src, /function frame\(t\) \{\s+raf = 0;\s+if \(dead \|\| off\) return;/);
  assert.match(src, /if \(!dead && !off\) raf = requestAnimationFrame\(frame\);/);
});

// Mount with a fake frame queue, motion setting, and panel, so the loop
// lifecycle runs without a browser. flush(t) runs the pending frame at
// time t, if any. click(selector) fires the panel button handler.
function mountWithFakeFrames(options = {}, { storedOff = false, search = "" } = {}) {
  let nextId = 1;
  const pending = new Map();
  const reduced = {
    matches: false,
    listeners: new Set(),
    addEventListener: (type, fn) => reduced.listeners.add(fn),
    removeEventListener: (type, fn) => reduced.listeners.delete(fn),
  };
  const stub = () => {
    let text = "";
    const el = {
      hidden: false,
      textWrites: 0,
      get textContent() { return text; },
      set textContent(value) { el.textWrites += 1; text = value; },
      innerHTML: "",
      className: "",
      width: 0,
      height: 0,
      style: { setProperty() {}, removeProperty() {} },
      classList: { add() {}, remove() {}, toggle() {} },
      handlers: {},
      addEventListener(type, fn) { el.handlers[type] = fn; },
      removeEventListener() {},
      setAttribute() {},
      append() {},
      remove() {},
      focus() {},
      getContext: () => ({}),
      getBoundingClientRect: () => ({ left: 0, top: 0, bottom: 0, width: 0, height: 0 }),
      closest: () => null,
      querySelector: () => null,
    };
    return el;
  };
  const panelParts = new Map();
  const panelRoot = stub();
  panelRoot.querySelector = (selector) => {
    if (!panelParts.has(selector)) panelParts.set(selector, stub());
    return panelParts.get(selector);
  };
  const blocks = [0, 1, 2].map(() => {
    const el = stub();
    el.textContent = "one two three four five six seven eight nine ten";
    return el;
  });
  const store = new Map(storedOff ? [["eido-weave-off", "1"]] : []);
  const fakeWindow = {
    matchMedia: () => reduced,
    location: { search },
    scrollX: 0,
    scrollY: 0,
    innerWidth: 1000,
    innerHeight: 800,
    devicePixelRatio: 1,
    addEventListener() {},
    removeEventListener() {},
    getComputedStyle: () => ({ position: "static", getPropertyValue: () => "" }),
    localStorage: {
      getItem: (k) => (store.has(k) ? store.get(k) : null),
      setItem: (k, v) => store.set(k, v),
      removeItem: (k) => store.delete(k),
    },
  };
  const fakeDocument = {
    defaultView: fakeWindow,
    documentElement: stub(),
    body: stub(),
    activeElement: null,
    createElement: (tag) => (tag === "div" ? panelRoot : stub()),
    createTextNode: (text) => ({ textContent: text }),
  };
  const root = { querySelectorAll: () => blocks };
  const saved = {};
  for (const name of ["document", "window", "Element", "IntersectionObserver", "requestAnimationFrame", "cancelAnimationFrame"]) {
    saved[name] = globalThis[name];
  }
  globalThis.document = fakeDocument;
  globalThis.window = fakeWindow;
  globalThis.Element = class {};
  globalThis.IntersectionObserver = class { observe() {} disconnect() {} };
  globalThis.requestAnimationFrame = (cb) => {
    const id = nextId;
    nextId += 1;
    pending.set(id, cb);
    return id;
  };
  globalThis.cancelAnimationFrame = (id) => pending.delete(id);
  try {
    const handle = setupReadingWeave({ root, motion: false, panel: true, params: false, ...options });
    return {
      handle,
      pending,
      debug: () => panelParts.get(".attn-debug"),
      click(selector) { panelParts.get(selector).handlers.click(); },
      flush(t) {
        const entry = [...pending.entries()][0];
        if (!entry) return false;
        pending.delete(entry[0]);
        entry[1](t);
        return true;
      },
      restore() {
        for (const [name, value] of Object.entries(saved)) {
          if (value === undefined) delete globalThis[name];
          else globalThis[name] = value;
        }
      },
    };
  } catch (error) {
    for (const [name, value] of Object.entries(saved)) {
      if (value === undefined) delete globalThis[name];
      else globalThis[name] = value;
    }
    throw error;
  }
}

test("a stored off choice rests, switching on wakes, switching off rests again", () => {
  const mounted = mountWithFakeFrames({}, { storedOff: true });
  try {
    assert.equal(mounted.pending.size, 0);
    assert.equal(mounted.flush(1000), false);
    mounted.click(".attn-on");
    assert.equal(mounted.pending.size, 1);
    assert.equal(mounted.flush(1000), true);
    assert.equal(mounted.pending.size, 1);
    assert.equal(mounted.flush(1016), true);
    assert.equal(mounted.pending.size, 1);
    mounted.click(".attn-x");
    assert.equal(mounted.pending.size, 0);
    assert.equal(mounted.flush(1032), false);
    mounted.click(".attn-on");
    assert.equal(mounted.pending.size, 1);
    mounted.handle.destroy();
    assert.equal(mounted.pending.size, 0);
    mounted.handle.destroy();
    assert.equal(mounted.pending.size, 0);
  } finally {
    mounted.handle.destroy();
    mounted.restore();
  }
});

test("destroy from inside onChange queues nothing after the frame", () => {
  let mounted;
  mounted = mountWithFakeFrames({
    pin: 0.5,
    onChange: () => mounted.handle.destroy(),
  });
  try {
    assert.equal(mounted.pending.size, 1);
    assert.equal(mounted.flush(1000), true);
    assert.equal(mounted.pending.size, 1);
    assert.equal(mounted.flush(1016), true);
    assert.equal(mounted.pending.size, 0);
    assert.equal(mounted.flush(1032), false);
  } finally {
    mounted.handle.destroy();
    mounted.restore();
  }
});

test("the debug line is written only when its text changes", () => {
  const mounted = mountWithFakeFrames({ pin: 0.5, params: true }, { search: "?attn" });
  try {
    const dbg = mounted.debug();
    assert.match(dbg.textContent, /restless 0\.50 \(pinned\)/);
    const writes = dbg.textWrites;
    assert.equal(mounted.flush(1000), true);
    assert.equal(mounted.flush(1016), true);
    assert.equal(mounted.flush(1032), true);
    assert.equal(dbg.textWrites, writes, "still frames write no debug text");
    mounted.handle.pin(0.75);
    assert.equal(mounted.flush(1048), true);
    assert.equal(dbg.textWrites, writes + 1);
    assert.match(dbg.textContent, /restless 0\.75 \(pinned\)/);
    assert.equal(mounted.flush(1064), true);
    assert.equal(dbg.textWrites, writes + 1);
  } finally {
    mounted.handle.destroy();
    mounted.restore();
  }
});

test("bad inputs are refused instead of poisoning the score", () => {
  assert.throws(() => clamp01(NaN), TypeError);
  assert.throws(() => clamp01("0.5"), TypeError);
  assert.equal(clamp01(Infinity), 1);
  assert.throws(() => smoothstep(0.5, 0.5, 0.5), RangeError);
  assert.throws(() => smoothstep(1, 0, 0.5), RangeError);
  assert.throws(() => countWords(null), TypeError);
  assert.throws(() => isReadable("10"), TypeError);
  assert.throws(() => dwellNeeded(100, 0), RangeError);
  assert.throws(() => dwellNeeded(NaN), TypeError);
  assert.throws(() => readReward(-10000), RangeError);
  assert.throws(() => skipPenalty(-1000), RangeError);
  assert.throws(() => skipPenalty(60, "yes"), TypeError);
  assert.throws(() => statusFor(NaN, false), TypeError);
  assert.throws(() => statusFor(5, false), RangeError);
  assert.throws(() => shouldWarn(NaN, false), TypeError);
  assert.throws(() => waveCap(NaN), TypeError);
  assert.throws(() => waveCap(-1), RangeError);
  assert.throws(() => motionLevels(NaN), TypeError);
  assert.throws(() => motionLevels(5), RangeError);
  assert.throws(() => setupReadingWeave({ pin: NaN }), TypeError);
  assert.throws(() => setupReadingWeave({ wordsPerSecond: 0 }), RangeError);
});

test("samples and steps refuse bad time, ranges and shapes, and leave state alone", () => {
  assert.throws(() => scrollSample(0, NaN, 100, 800), TypeError);
  assert.throws(() => scrollSample(0, 100, -100, 800), RangeError);
  assert.throws(() => scrollSample(0, 10, 100, -800), RangeError);
  assert.throws(() => scrollSample(0, -50, 100, 800, 5), RangeError);
  const cur = { x: 0, y: 0, t: 0, heading: 0, omega: 0, speed: 0, jolt: 0, still: 0, has: true };
  assert.throws(() => cursorSample(cur, NaN, 0, 16), TypeError);
  assert.deepEqual(cur, { x: 0, y: 0, t: 0, heading: 0, omega: 0, speed: 0, jolt: 0, still: 0, has: true });
  assert.throws(() => cursorSample(cur, 100, 0, -1), RangeError);
  assert.throws(() => cursorSample(null, 0, 0, 0), TypeError);
  assert.throws(() => decayScrollSpeed(100, -1, 0), RangeError);
  assert.throws(() => decayCursor(1, -1), RangeError);
  assert.throws(() => isSteady(NaN, 0), TypeError);
  assert.throws(() => scoreStep(NaN, quiet, 0.1), TypeError);
  assert.throws(() => scoreStep(0.5, { ...quiet, scrollSpeed: 3000 }, -1), RangeError);
  assert.throws(() => scoreStep(0.5, { ...quiet, jolt: 100 }, 0.1), RangeError);
  assert.throws(() => scoreStep(0.5, { ...quiet, flips: "3", sinceScrollMs: 100 }, 0.1), RangeError);
  assert.throws(() => scoreStep(0.5, null, 0.1), TypeError);
});

test("waves, field, words and links refuse bad shapes and ranges", () => {
  assert.throws(() => makeWave(0, 0, 1, 2, seq(0.5)), RangeError);
  assert.throws(() => makeWave(0, 0, 1, 0.5, () => 2), RangeError);
  assert.throws(() => makeWave(0, 0, 1, 0.5, 5), TypeError);
  const v = makeWave(0, 0, 1, 0.5, seq(0.5));
  assert.throws(() => advanceWave(v, -1), RangeError);
  assert.equal(v.age, 0);
  assert.throws(() => waveField(NaN, 0, [], 0.9, 1), TypeError);
  assert.throws(() => waveField(0, 0, null), TypeError);
  assert.throws(() => waveField(0, 0, [{ ...v, len: 0 }]), RangeError);
  assert.throws(() => wordDisplacement(NaN, motionLevels(1)), TypeError);
  assert.throws(() => wordDisplacement(0.5, null), TypeError);
  const input = { fx: 1, fy: 1, dx: 5, dy: 0, dist: 5, still: 0, speed: 1 };
  assert.throws(() => linkOffset({ ...input, fx: NaN }, motionLevels(1)), TypeError);
  assert.throws(() => linkOffset({ ...input, still: NaN }, motionLevels(1)), TypeError);
  assert.throws(() => linkOffset({ ...input, dx: 1000 }, motionLevels(1)), RangeError);
  assert.throws(() => linkOffset({ ...input, speed: 100 }, motionLevels(1)), RangeError);
  assert.throws(() => linkOffset(null, motionLevels(1)), TypeError);
});
