// The soundtrack cue pieces and the chord lift, checked without a browser.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { parseSrt, cueIndexAt, clockText, chordLift } from "../site/assets/harmonic-cues.js";

test("parseSrt reads the real lyric file: 32 contiguous cues, 0 to 168 s", () => {
  const text = readFileSync(
    new URL("../examples/research/causal-harmonic/originals/paracausal-loom-lyrics.srt", import.meta.url),
    "utf8",
  );
  const timing = parseSrt(text);
  assert.equal(timing.length, 32);
  assert.deepEqual(timing[0], { start: 0, end: 8 });
  assert.deepEqual(timing[31], { start: 165, end: 168 });
  for (let i = 1; i < timing.length; i += 1) assert.equal(timing[i].start, timing[i - 1].end);
  const page = readFileSync(new URL("../site/causal-harmonic/soundtrack.html", import.meta.url), "utf8");
  assert.equal((page.match(/<li><span>/g) || []).length, timing.length, "one page line per cue");
});

test("parseSrt scales a short fraction as a decimal fraction", () => {
  assert.deepEqual(parseSrt("1\n00:00:01,5 --> 00:00:02,50\nx"), [{ start: 1.5, end: 2.5 }]);
  assert.deepEqual(parseSrt("1\n00:00:01.500 --> 00:00:02.000\nx"), [{ start: 1.5, end: 2 }]);
  assert.deepEqual(parseSrt("1\n00:00:01,1234 --> 00:00:02,000\nx"), [null]);
});

test("parseSrt refuses bad clock fields and an end at or before the start", () => {
  assert.deepEqual(parseSrt("1\n00:99:99,000 --> 00:00:02,000\nx"), [null]);
  assert.deepEqual(parseSrt("1\n00:00:10,000 --> 00:00:05,000\nx"), [null]);
  assert.deepEqual(parseSrt("1\n00:00:10,000 --> 00:00:10,000\nx"), [null]);
  assert.deepEqual(parseSrt("1\nthe time 00:00:03,000 --> 00:00:04,000 in words\nx"), [null]);
});

test("parseSrt keeps a broken block in its slot so later lines stay lined up", () => {
  const timing = parseSrt(
    "1\n00:00:00,000 --> 00:00:01,000\nx\n\n2\nbroken\ny\n\n3\n00:00:02,000 --> 00:00:03,000\nz\n",
  );
  assert.deepEqual(timing, [{ start: 0, end: 1 }, null, { start: 2, end: 3 }]);
  assert.equal(cueIndexAt(timing, 2.5), 2);
  assert.deepEqual(parseSrt(""), []);
  assert.deepEqual(parseSrt("\n\n  \n"), []);
  assert.throws(() => parseSrt(null), TypeError);
  assert.throws(() => parseSrt(42), TypeError);
});

test("parseSrt takes CRLF, a byte order mark, and cue settings after the end", () => {
  const text = "\uFEFF1\r\n00:00:00,000 --> 00:00:01,000 position:50%\r\nx\r\n\r\n2\r\n00:00:01,000 --> 00:00:02,000\r\ny\r\n";
  assert.deepEqual(parseSrt(text), [{ start: 0, end: 1 }, { start: 1, end: 2 }]);
});

test("cueIndexAt lights a line only inside its own start and end", () => {
  const timing = parseSrt("1\n00:00:00,000 --> 00:00:01,000\nx\n\n2\n00:00:10,000 --> 00:00:11,000\ny");
  assert.equal(cueIndexAt(timing, 0), 0);
  assert.equal(cueIndexAt(timing, 0.999), 0);
  assert.equal(cueIndexAt(timing, 1), -1, "the gap lights nothing");
  assert.equal(cueIndexAt(timing, 5), -1);
  assert.equal(cueIndexAt(timing, 10), 1);
  assert.equal(cueIndexAt(timing, 11), -1, "past the last end lights nothing");
  assert.equal(cueIndexAt(timing, 99), -1);
  assert.equal(cueIndexAt(timing, -1), -1);
  assert.equal(cueIndexAt(timing, NaN), -1);
  assert.equal(cueIndexAt(timing, Infinity), -1);
  assert.equal(cueIndexAt([], 0), -1);
  assert.throws(() => cueIndexAt(null, 0), TypeError);
});

test("cueIndexAt picks the latest start when cues overlap or sit out of order", () => {
  const timing = parseSrt("1\n00:00:10,000 --> 00:00:11,000\nx\n\n2\n00:00:00,000 --> 00:00:01,000\ny");
  assert.equal(cueIndexAt(timing, 10.5), 0);
  assert.equal(cueIndexAt(timing, 0.5), 1);
  const overlap = [{ start: 0, end: 10 }, { start: 5, end: 6 }];
  assert.equal(cueIndexAt(overlap, 5.5), 1);
  assert.equal(cueIndexAt(overlap, 7), 0);
});

test("clockText prints minutes and seconds, and 0:00 for a bad time", () => {
  assert.equal(clockText(0), "0:00");
  assert.equal(clockText(9.9), "0:09");
  assert.equal(clockText(168), "2:48");
  assert.equal(clockText(3661), "61:01");
  for (const bad of [Infinity, -Infinity, NaN, -5, "90", null, undefined]) {
    assert.equal(clockText(bad), "0:00", `clockText(${bad})`);
  }
});

test("chordLift lifts the lowest voice to at least 110 Hz by octaves", () => {
  assert.equal(chordLift([27.5, 55]), 4);
  assert.equal(chordLift([55, 82.5]), 2);
  assert.equal(chordLift([110, 165]), 1);
  assert.equal(chordLift([220, 275, 330, 385]), 1);
  assert.equal(chordLift([109.9]), 2);
  assert.equal(chordLift([34.375, 51.5625]), 4);
});

test("chordLift refuses voices it cannot lift instead of doubling forever", () => {
  assert.throws(() => chordLift([]), TypeError);
  assert.throws(() => chordLift(null), TypeError);
  assert.throws(() => chordLift("220"), TypeError);
  for (const bad of [[0], [-55], [55, 0], [NaN], [Infinity], ["220"], [null], [5e-324]]) {
    assert.throws(() => chordLift(bad), RangeError, `chordLift(${bad})`);
  }
});
