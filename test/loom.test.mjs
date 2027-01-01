// The loom's pure rules: the weft field, ripples, and the geometry that
// decides when a wavefront has revealed a block.
import { test } from "node:test";
import fs from "node:fs";
import assert from "node:assert/strict";
import { LOOM, PACE, bandSpan, clamp, clamp01, lerp, smooth, mediumScale, calmWakeDelay, partialAmps, partialFreq, restAmp, threadDisplacement, rippleAt, rectReach, unfoldProgress, frontOrigin, frontSpeed, palette, voiceHue, threadGap, oklchToRgb, TIDE_HUE, VOICE_OFFSETS } from "../site/assets/loom-core.js";

test("threads are pinned at both selvedges", () => {
  const amps = partialAmps(12.3, 0.4);
  for (const i of [0, 3, 17]) {
    assert.ok(Math.abs(threadDisplacement(0, i, 5.5, amps)) < 1e-12);
    assert.ok(Math.abs(threadDisplacement(1, i, 5.5, amps)) < 1e-12);
  }
  assert.ok(Math.abs(threadDisplacement(0.37, 2, 5.5, amps)) > 1e-3, "and free in between");
});

test("partials follow a bounded harmonic rolloff, and energy lifts the upper ones", () => {
  const calm = partialAmps(7, 0), restless = partialAmps(7, 1);
  assert.equal(calm.length, LOOM.HARMONICS);
  calm.forEach((a, k) => {
    assert.ok(a <= restAmp(k + 1) * (1 + LOOM.BREATH) + 1e-12);
    assert.ok(a >= restAmp(k + 1) * (1 - LOOM.BREATH) - 1e-12);
  });
  assert.ok(restless[6] / calm[6] > restless[0] / calm[0], "restlessness brightens the top of the series");
});

test("a ripple is zero before it starts, after it dies, and far from its front", () => {
  assert.equal(rippleAt(10, -0.1, 500), 0);
  assert.equal(rippleAt(10, LOOM.RIPPLE_LIFE + 0.01, 500), 0);
  assert.equal(rippleAt(5000, 0.5, 500, 1, 40), 0);
  assert.ok(Math.abs(rippleAt(250, 0.5, 500, 1, 40)) > 0.3, "and strong on its front");
});

test("rectReach gives the nearest and farthest distance to a block", () => {
  const r = { left: 100, top: 100, width: 200, height: 100 };
  assert.deepEqual(rectReach(150, 150, r).near, 0);
  assert.equal(rectReach(0, 150, r).near, 100);
  assert.equal(rectReach(100, 100, r).far, Math.hypot(200, 100));
});

test("unfolding is monotonic, bounded, and complete only after the far corner", () => {
  const reach = { near: 100, far: 400 };
  let last = -1;
  for (let r = 0; r <= 600; r += 25) {
    const p = unfoldProgress(r, reach, 50);
    assert.ok(p >= last && p >= 0 && p <= 1);
    last = p;
  }
  assert.equal(unfoldProgress(100, reach, 50), 0);
  assert.ok(unfoldProgress(440, reach, 50) < 1);
  assert.equal(unfoldProgress(450, reach, 50), 1);
});

test("a front starts at a recent pointer, otherwise at the edge the block came from", () => {
  const vw = 1000, vh = 800;
  assert.equal(frontOrigin({ pointer: { x: 300, y: 200, t: 1000 }, now: 2000, vw, vh, scrollDir: 1 }).cause, "pointer");
  const stale = frontOrigin({ pointer: { x: 300, y: 200, t: 0 }, now: 9000, vw, vh, scrollDir: 1 });
  assert.equal(stale.cause, "edge");
  assert.equal(stale.y, vh, "scrolling down: from the bottom edge");
  assert.equal(frontOrigin({ pointer: null, now: 0, vw, vh, scrollDir: -1 }).y, 0, "scrolling up: from the top edge");
  assert.ok(Math.abs(frontSpeed(vw, vh) * LOOM.FRONT_SECONDS - Math.hypot(vw, vh)) < 1e-9);
});

const lum = ([r, g, b]) => {
  const ch = (v) => { v /= 255; return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; };
  return 0.2126 * ch(r) + 0.7152 * ch(g) + 0.0722 * ch(b);
};
const contrast = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };
const rgbOf = (cssColour) => cssColour.match(/\d+/g).slice(0, 3).map(Number);

test("OKLCH converts exactly at the poles and never leaves the sRGB gamut", () => {
  assert.deepEqual(oklchToRgb(1, 0, 0), [255, 255, 255]);
  assert.deepEqual(oklchToRgb(0, 0, 0), [0, 0, 0]);
  for (let h = 0; h < 360; h += 15) for (const L of [0.2, 0.5, 0.8]) {
    for (const v of oklchToRgb(L, 0.4, h)) assert.ok(Number.isInteger(v) && v >= 0 && v <= 255);
  }
});

test("the tide palette turns with one hue and keeps text readable in both themes", () => {
  for (const light of [false, true]) {
    for (const hue of [TIDE_HUE, 16, 100, 292]) {
      const p = palette(hue, light);
      assert.equal(p.hue, hue);
      const bg = p.bgRgb;
      assert.ok(contrast(p.inkRgb, bg) >= 12, `ink on ground at hue ${hue} (${light ? "light" : "dark"})`);
      assert.ok(contrast(rgbOf(p.muted), bg) >= 4.5, `muted text at hue ${hue} (${light ? "light" : "dark"})`);
      assert.ok(contrast(p.voiceRgb(0), bg) >= 3, `crest marks at hue ${hue} (${light ? "light" : "dark"})`);
      assert.notDeepEqual(p.voiceRgb(0), p.voiceRgb(1), "crest and trough differ");
      assert.match(p.phase(-0.5, 1), /^rgb\(/);
    }
  }
  assert.equal(palette(400, false).hue, 40);
  assert.equal(voiceHue(196, 1), (196 + VOICE_OFFSETS[1]) % 360);
  assert.ok(threadGap(200) >= 14);
});

test("bad scalar inputs fail instead of returning NaN or a string", () => {
  assert.throws(() => clamp(NaN, 0, 1), TypeError);
  assert.throws(() => clamp("0.5", 0, 1), TypeError);
  assert.throws(() => clamp(0.5, 1, 0), RangeError);
  assert.throws(() => smooth(NaN), TypeError);
  assert.throws(() => lerp("0", "10", 0.5), TypeError);
  assert.throws(() => restAmp(0), RangeError);
  assert.throws(() => restAmp(1.5), RangeError);
  assert.throws(() => partialFreq(-1), RangeError);
  assert.throws(() => threadGap(NaN), TypeError);
  assert.throws(() => threadGap(-800), RangeError);
  assert.equal(clamp01(2), 1, "clamping a finite value stays");
  assert.equal(clamp01(-2), 0);
  assert.equal(smooth(2), 1);
  assert.equal(threadGap(200), 14, "the 14 px floor stays");
});

test("bad field and geometry inputs fail at the door", () => {
  assert.throws(() => partialAmps(NaN), TypeError);
  assert.throws(() => partialAmps(0, 5), RangeError);
  assert.throws(() => partialAmps(0, -1), RangeError);
  assert.throws(() => partialAmps(0, 0, 0), RangeError);
  assert.throws(() => partialAmps(0, 0, 2.5), RangeError);
  assert.throws(() => threadDisplacement(NaN, 0, 0, [1]), TypeError);
  assert.throws(() => threadDisplacement(0.5, 1.5, 0, [1]), RangeError);
  assert.throws(() => threadDisplacement(0.5, 0, 0, null), TypeError);
  assert.throws(() => threadDisplacement(0.5, 0, 0, ["1"]), TypeError);
  assert.throws(() => rippleAt(-10, 0.1, 500), RangeError);
  assert.throws(() => rippleAt(10, NaN, 500), TypeError);
  assert.throws(() => rippleAt(250, 0.5, 500, 1, 0), RangeError);
  assert.equal(rippleAt(10, -0.1, 500), 0, "a ripple before it starts still returns 0");
  assert.throws(() => rectReach(NaN, 0, { left: 0, top: 0, width: 10, height: 10 }), TypeError);
  assert.throws(() => rectReach(0, 0, { left: 0, top: 0, width: -10, height: 10 }), RangeError);
  assert.throws(() => rectReach(0, 0, null), TypeError);
  assert.throws(() => frontSpeed(-1000, 800), RangeError);
  assert.throws(() => unfoldProgress(NaN, { near: 100, far: 400 }, 50), TypeError);
  assert.throws(() => unfoldProgress(150, { near: 100, far: 50 }, 0), RangeError);
  assert.throws(() => unfoldProgress(150, null, 50), TypeError);
  assert.throws(() => frontOrigin(null), TypeError);
  assert.throws(() => frontOrigin({ pointer: null, now: 0, vw: NaN, vh: 800, scrollDir: 1 }), TypeError);
  assert.throws(() => frontOrigin({ pointer: null, now: 0, vw: 1000, vh: 800, scrollDir: NaN }), TypeError);
  const future = frontOrigin({ pointer: { x: 10, y: 10, t: 99999 }, now: 0, vw: 1000, vh: 800, scrollDir: 1 });
  assert.equal(future.cause, "edge", "a pointer stamped in the future is not recent");
});

test("bad colour inputs fail instead of returning NaN colours", () => {
  assert.throws(() => oklchToRgb(0.5, 0.1, NaN), TypeError);
  assert.throws(() => oklchToRgb(2, 0, 0), RangeError);
  assert.throws(() => oklchToRgb(0.5, -0.5, 0), RangeError);
  assert.throws(() => oklchToRgb(0.5, Infinity, 0), TypeError);
  assert.throws(() => voiceHue(196, 1.5), RangeError);
  assert.throws(() => voiceHue(NaN, 0), TypeError);
  assert.throws(() => palette(NaN, false), TypeError);
  assert.throws(() => palette("196", false), TypeError);
  assert.throws(() => palette(196, "yes"), TypeError);
  const p = palette(196, false);
  assert.throws(() => p.voice(NaN), TypeError);
  assert.throws(() => p.voice(1.5), RangeError);
  assert.throws(() => p.voice(0, NaN), TypeError);
  assert.throws(() => p.phase(NaN), TypeError);
  assert.equal(p.voice(7), p.voice(0), "voice indices still wrap");
  assert.equal(voiceHue(196, 7), voiceHue(196, 0));
  assert.match(p.phase(5), /^rgb\(/, "a phase past 1 still caps at full strength");
});

test("bandSpan covers everything a ripple can move, and no thread beyond it", () => {
  const speed = 900, width = 50;
  for (const age of [0.05, 0.4, 1.3]) for (const dy of [0, 80, -400, 1300]) {
    const span = bandSpan(dy, speed * age - width * 3, speed * age + width * 3);
    for (let x = -1600; x <= 1600; x += 7) {
      const inside = span && Math.abs(x) >= span.from && Math.abs(x) <= span.to;
      if (!inside) assert.equal(Math.abs(rippleAt(Math.hypot(x, dy), age, speed, 1, width)) < 1e-9 || Math.abs(Math.hypot(x, dy) - speed * age) > width * 2.99, true);
    }
  }
  assert.equal(bandSpan(500, 100, 300), null);
});

test("the medium's backing store is bounded, and never coarser than the page", () => {
  assert.equal(mediumScale(1280, 800, 1), 1);
  assert.equal(mediumScale(1280, 800, 2), PACE.MEDIUM_SCALE);
  assert.equal(mediumScale(3840, 2160, 2), 1);
  const s = mediumScale(2560, 1440, 2);
  assert.ok(s >= 1 && 2560 * 1440 * s * s <= PACE.MEDIUM_PIXELS * 1.001);
});

test("the frame cap keeps ordinary displays at full rate and halves fast ones", () => {
  const drawnPerSecond = (hz) => hz / Math.ceil(PACE.FRAME_MS / (1000 / hz));
  for (const hz of [60, 75, 90, 100]) assert.equal(drawnPerSecond(hz), hz);
  assert.equal(drawnPerSecond(120), 60);
  assert.equal(drawnPerSecond(144), 72);
  assert.ok(drawnPerSecond(240) <= 90);
});

test("the calm wake waits for the medium due time, and no longer", () => {
  assert.equal(calmWakeDelay(1000, 1000), PACE.CALM_MS);
  assert.equal(calmWakeDelay(1010, 1000), PACE.CALM_MS - 10);
  assert.equal(calmWakeDelay(1000 + PACE.CALM_MS, 1000), 0);
  assert.equal(calmWakeDelay(2000, 1000), 0);
  assert.equal(calmWakeDelay(1000, -Infinity), 0);
  assert.equal(calmWakeDelay(1000, NaN), 0);
});

test("the frame loop schedules a calm wake instead of rescheduling unconditionally", () => {
  const loom = fs.readFileSync(new URL("../site/assets/loom.js", import.meta.url), "utf8");
  assert.match(loom, /calmTimer = setTimeout\(\(\) => \{ calmTimer = 0; kick\(\); \}, delay\)/);
  assert.match(loom, /if \(calmTimer\) \{ clearTimeout\(calmTimer\); calmTimer = 0; \}/);
  assert.match(loom, /if \(!red\) scheduleNext\(nowMs\);/);
  assert.doesNotMatch(loom, /if \(!red && !document\.hidden\) raf = requestAnimationFrame\(frame\);/);
});

test("a palette's cached shades are the colours asked for", () => {
  const p = palette(TIDE_HUE, false), [r, g, b] = p.voiceRgb(0);
  assert.equal(p.crest(1), `rgb(${r} ${g} ${b})`);
  for (const a of [0, 0.3, 0.1234, 0.3]) assert.equal(p.crest(a), `rgb(${r} ${g} ${b} / ${a.toFixed(3)})`);
  assert.equal(p.voice(-7, 0.5), p.voice(0, 0.5), "voices wrap");
  assert.equal(p.phase(-1, 0.5), p.trough(0.5));
});
