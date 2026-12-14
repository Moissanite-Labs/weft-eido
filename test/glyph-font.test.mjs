import assert from "node:assert/strict";
import test from "node:test";
import {
  CHARSET,
  GLYPH_COLS,
  GLYPH_ROWS,
  encodeFontTable,
  fontCode,
  glyphBit,
  packGlyph,
  packLabel,
} from "../src/glyph-font.js";

const A_ROWS = [".###.", "#...#", "#...#", "#####", "#...#", "#...#", "#...#"];

test("a 5x7 glyph needs 35 bits, so it is packed into two u32 words (corpus single-u32 packing cannot work)", () => {
  assert.equal(GLYPH_COLS * GLYPH_ROWS, 35);
  const [lo, hi] = packGlyph(A_ROWS);
  assert.ok(lo < 2 ** 20 && hi < 2 ** 15);
});

test("packed glyphs decode back to the source bitmap", () => {
  const words = packGlyph(A_ROWS);
  for (let r = 0; r < 7; r++) {
    const row = Array.from({ length: 5 }, (_, c) => (glyphBit(words, c, r) ? "#" : ".")).join("");
    assert.equal(row, A_ROWS[r]);
  }
  assert.equal(glyphBit(words, -1, 0), 0);
  assert.equal(glyphBit(words, 5, 0), 0);
  assert.equal(glyphBit(words, 0, 7), 0);
});

test("every repository-name character has a non-empty glyph; distinct characters have distinct glyphs", () => {
  const table = encodeFontTable();
  const seen = new Map();
  for (const ch of CHARSET) {
    const code = ch.charCodeAt(0);
    const key = `${table[code * 2]}:${table[code * 2 + 1]}`;
    if (ch !== " ") assert.notEqual(key, "0:0", `glyph for ${JSON.stringify(ch)} is empty`);
    assert.ok(!seen.has(key), `${JSON.stringify(ch)} duplicates ${JSON.stringify(seen.get(key))}`);
    seen.set(key, ch);
  }
  for (const name of ["compass", "banu-musa", "moissanite-HQ", "mulla-sadra", "SYM-2P"]) {
    for (const ch of name) assert.notEqual(fontCode(ch), 63, `${ch} in ${name}`);
  }
});

test("labels pack four ASCII codes per u32, little-endian, uppercased", () => {
  const { words, length } = packLabel("aywa-2");
  assert.equal(length, 6);
  const codes = [];
  for (let k = 0; k < length; k++) codes.push((words[k >> 2] >>> (8 * (k & 3))) & 255);
  assert.equal(String.fromCharCode(...codes), "AYWA-2");
  assert.equal(packLabel("x".repeat(40)).length, 16);
});

test("bad rows, words, coordinates, characters and labels are refused instead of loaded", () => {
  // Rows: only strings of '#' and '.' cells pack.
  assert.throws(() => packGlyph(Array(7).fill("XXXXX")), TypeError);
  assert.throws(() => packGlyph(Array(7).fill(["#", ".", ".", ".", "."])), TypeError);
  assert.throws(() => packGlyph([null, ...A_ROWS.slice(1)]), TypeError);
  assert.throws(() => packGlyph(new Array(7)), TypeError);

  // Words and coordinates: NaN used to return bit 0 of the high word.
  const words = packGlyph(A_ROWS);
  assert.throws(() => glyphBit(words, NaN, 0), TypeError);
  assert.throws(() => glyphBit(words, 0, NaN), TypeError);
  assert.throws(() => glyphBit(words, 0.9, 0), TypeError);
  assert.throws(() => glyphBit(words, "2", "3"), TypeError);
  assert.throws(() => glyphBit([], 1, 0), TypeError);
  assert.throws(() => glyphBit("12", 1, 0), TypeError);
  assert.throws(() => glyphBit([1.9, 0], 0, 0), TypeError);
  assert.throws(() => glyphBit([-1, 0], 0, 0), TypeError);
  assert.throws(() => glyphBit(null, 0, 0), TypeError);
  assert.equal(glyphBit(new Uint32Array(words), 1, 0), 1);
  assert.equal(glyphBit(words, -1, 0), 0);
  assert.equal(glyphBit(words, 5, 0), 0);

  // One character only; unknown characters still draw '?'.
  assert.throws(() => fontCode(["A"]), TypeError);
  assert.throws(() => fontCode(""), TypeError);
  assert.throws(() => fontCode("AB"), TypeError);
  assert.throws(() => fontCode(null), TypeError);
  assert.equal(fontCode("a"), 65);
  assert.equal(fontCode("!"), 63);
  assert.equal(fontCode("\u{1F600}"), 63);

  // Labels: text and limit are checked, characters count by code point.
  assert.throws(() => packLabel(null), TypeError);
  assert.throws(() => packLabel(undefined), TypeError);
  assert.throws(() => packLabel(123), TypeError);
  assert.throws(() => packLabel("HELLO!", -1), RangeError);
  assert.throws(() => packLabel("HELLO", NaN), TypeError);
  assert.throws(() => packLabel("HELLO", 2.5), TypeError);
  assert.throws(() => packLabel("HELLO", "8"), TypeError);
  assert.equal(packLabel("HELLO", 0).length, 0);
  const emoji = packLabel("\u{1F600}A");
  assert.equal(emoji.length, 2);
  assert.equal(emoji.words[0] & 255, 63);
  assert.equal((emoji.words[0] >>> 8) & 255, 65);
});
