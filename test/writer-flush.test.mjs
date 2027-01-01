// Harmonic numbers writer (#135, proposal 1).
// The page runs in a browser, so this replays the real writer from
// site/assets/harmonic.js with a fake clock and controlled timers.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const js = fs.readFileSync(path.join(repo, "site", "assets", "harmonic.js"), "utf8");

function harness() {
  const start = js.indexOf("function writer");
  const end = js.indexOf("\n}\n", start);
  assert.ok(start >= 0 && end > start, "writer found in harmonic.js");
  const src = js.slice(start, end + 3);
  let now = 1000;
  const timers = new Map();
  let nextId = 1;
  const performance = { now: () => now };
  const setTimeoutFake = (fn, ms) => { const id = nextId++; timers.set(id, { fn, at: now + ms }); return id; };
  const clearTimeoutFake = (id) => { timers.delete(id); };
  const writer = new Function("performance", "setTimeout", "clearTimeout", `${src}; return writer;`)(
    performance, setTimeoutFake, clearTimeoutFake,
  );
  const advance = (ms) => {
    now += ms;
    for (const [id, t] of [...timers]) if (t.at <= now) { timers.delete(id); t.fn(); }
  };
  return { writer, advance, timers, setNow: (v) => { now = v; } };
}

test("the last throttled value paints when the window ends", () => {
  const { writer, advance } = harness();
  const el = { textContent: "" };
  const write = writer(el, 150);
  write("K = 0.60");
  advance(50); write("K = 0.61");
  advance(50); write("K = 0.62");
  assert.equal(el.textContent, "K = 0.60", "throttled calls wait");
  advance(50);
  assert.equal(el.textContent, "K = 0.62", "the latest value lands with no later call");
});

test("a lazy text function runs at paint time, not at call time", () => {
  const { writer, advance } = harness();
  const el = { textContent: "" };
  const write = writer(el, 150);
  let value = 0.6;
  let builds = 0;
  const build = () => { builds += 1; return `K = ${value.toFixed(2)}`; };
  write(build);
  advance(50); value = 0.61; write(build);
  advance(50); value = 0.62; write(build);
  assert.equal(builds, 1, "throttled calls do not build text");
  advance(50);
  assert.equal(builds, 2, "one build for the flush");
  assert.equal(el.textContent, "K = 0.62", "the flush reads the current state");
});

test("a forced call paints at once and cancels the pending flush", () => {
  const { writer, advance, timers } = harness();
  const el = { textContent: "" };
  const write = writer(el, 150);
  write("first");
  advance(50); write("pending");
  assert.equal(timers.size, 1, "a flush is scheduled");
  write("forced", true);
  assert.equal(el.textContent, "forced");
  assert.equal(timers.size, 0, "the pending flush is cancelled");
  advance(500);
  assert.equal(el.textContent, "forced", "nothing paints over the forced value");
});

test("an unthrottled writer paints every call and schedules nothing", () => {
  const { writer, timers } = harness();
  const el = { textContent: "" };
  const write = writer(el, 0);
  write("a"); write("b"); write("c");
  assert.equal(el.textContent, "c");
  assert.equal(timers.size, 0);
});
