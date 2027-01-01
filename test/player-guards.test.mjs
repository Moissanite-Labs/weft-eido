// Soundtrack player guards (#131, proposals 1, 2, 3).
// The page runs in a browser, so these read the source for the guards.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const js = fs.readFileSync(path.join(repo, "site", "assets", "harmonic.js"), "utf8");

test("a finished track paints the stopped state", () => {
  assert.match(js, /media\.addEventListener\("pause", paintStopped\);/,
    "pause paints the stopped state");
  assert.match(js, /media\.addEventListener\("ended", paintStopped\);/,
    "the end of a track paints the same stopped state");
  assert.match(js, /const paintStopped = \(\) => \{ btn\.textContent = "Play"; btn\.setAttribute\("aria-pressed", "false"\); nameBtn\("Play"\); drive\(null\); paintTime\(\); \};/,
    "the stop paint resets the label, the pressed state, and the drive");
});

test("the seek thumb rests while a hand drags it", () => {
  assert.match(js, /seek\?\.addEventListener\("pointerdown", \(\) => \{ scrubbing = true; \}\);/,
    "a pointer press starts the scrub");
  assert.match(js, /for \(const done of \["pointerup", "pointercancel"\]\) \{\s+seek\?\.addEventListener\(done, \(\) => \{ scrubbing = false; paintTime\(\); \}\);\s+\}/,
    "release or cancel ends the scrub and repaints");
  assert.match(js, /if \(!scrubbing\) seek\.value =/,
    "paintTime leaves the thumb alone mid-drag");
});

test("the seek slider announces a time, and repeat paints rest", () => {
  assert.match(js, /seek\.setAttribute\("aria-valuetext", words\);/,
    "the slider carries clock words for a screen reader");
  assert.match(js, /if \(words !== paintedWords\)/,
    "the words write only when they change");
  assert.match(js, /if \(time && label !== paintedClock\)/,
    "the clock text writes only when it changes");
  assert.match(js, /seek\.value = String\(Math\.round\(\(media\.currentTime \/ media\.duration\) \* 1000\) \|\| 0\);/,
    "the seek value rounds to the step the markup states");
});
