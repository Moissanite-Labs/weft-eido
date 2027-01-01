// Pure pieces of the harmonic pages, split out so Node can check them
// without a browser: the lyric timing file, which line is lit, the player
// clock, and the octave lift that puts a chord in speaker range.

const TIME = /^(\d+):([0-5]\d):([0-5]\d)[,.](\d{1,3})\s+-->\s+(\d+):([0-5]\d):([0-5]\d)[,.](\d{1,3})(\s.*)?$/;

const seconds = (h, m, s, frac) =>
  Number(h) * 3600 + Number(m) * 60 + Number(s) + Number(frac.padEnd(3, "0")) / 1000;

/**
 * Parse an SRT timing file into one slot per block, in file order.
 * A block with no valid timing line, or an end at or before its start,
 * keeps its slot as null, so slot i still lines up with line i on the page.
 * A fraction of one to three digits reads as a decimal fraction:
 * ,5 is half a second, ,50 is half a second, ,500 is half a second.
 */
export function parseSrt(text) {
  if (typeof text !== "string") throw new TypeError("parseSrt needs the file text");
  const clean = text.replace(/^\uFEFF/, "").replace(/\r\n?/g, "\n");
  const blocks = clean.split(/\n[ \t]*\n/).filter((b) => b.trim() !== "");
  return blocks.map((block) => {
    for (const line of block.split("\n")) {
      const m = TIME.exec(line.trim());
      if (!m) continue;
      const start = seconds(m[1], m[2], m[3], m[4]);
      const end = seconds(m[5], m[6], m[7], m[8]);
      return end > start ? { start, end } : null;
    }
    return null;
  });
}

/**
 * Which cue is lit at time t, or -1 for none. A cue lights only inside
 * its own start and end. When cues overlap, the latest start wins.
 */
export function cueIndexAt(timing, t) {
  if (!Array.isArray(timing)) throw new TypeError("cueIndexAt needs the timing list");
  if (typeof t !== "number" || !Number.isFinite(t) || t < 0) return -1;
  let best = -1;
  for (let i = 0; i < timing.length; i += 1) {
    const cue = timing[i];
    if (!cue || typeof cue.start !== "number" || typeof cue.end !== "number") continue;
    if (t >= cue.start && t < cue.end && (best === -1 || cue.start >= timing[best].start)) best = i;
  }
  return best;
}

/** Player clock as minutes and seconds. Unknown or bad times read 0:00. */
export function clockText(s) {
  if (typeof s !== "number" || !Number.isFinite(s) || s < 0) return "0:00";
  return `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}`;
}

/**
 * The power of two that lifts the lowest voice to at least 110 Hz,
 * ratios unchanged. Refuses an empty list and any voice that is not
 * a finite positive number, instead of doubling forever.
 */
export function chordLift(freqs) {
  if (!Array.isArray(freqs) || freqs.length === 0) {
    throw new TypeError("chordLift needs at least one frequency");
  }
  for (const f of freqs) {
    if (typeof f !== "number" || !Number.isFinite(f) || f <= 0) {
      throw new RangeError(`chordLift needs finite positive frequencies, got ${f}`);
    }
  }
  const lowest = Math.min(...freqs);
  if (lowest >= 110) return 1;
  const lift = 2 ** Math.ceil(Math.log2(110 / lowest));
  if (!Number.isFinite(lift) || lowest * lift < 110) {
    throw new RangeError(`chordLift cannot lift ${lowest} Hz into range`);
  }
  return lift;
}
