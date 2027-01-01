// Map layout split (#82, proposal 2). layoutMap runs in a browser, so this
// replays the shipped function with counting stand-ins for the field maths.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const js = fs.readFileSync(path.join(repo, "site", "assets", "ecosystem.js"), "utf8");
const start = js.indexOf("function layoutMap(");
const end = js.indexOf("\nfunction paintField(", start);
assert.ok(start >= 0 && end > start, "layoutMap found in ecosystem.js");
const body = js.slice(start, end);

function harness() {
  const MAP = { w: 0, h: 0, pos: null, r: null, frames: null, frame: -1, src: null, grid: null, buf: null, img: null, off: null, born: 0 };
  const calls = { settle: [], sources: [], grids: [] };
  const settle = (places, opts) => {
    calls.settle.push(opts);
    const pos = places.map((_, i) => ({ x: opts.width / (i + 2), y: opts.height / (i + 2) }));
    return { pos, r: places.map(() => 10), frames: [pos] };
  };
  const sources = (places, pos, opts) => {
    calls.sources.push(opts);
    return places.map((_, i) => ({ x: pos[i].x, y: pos[i].y, density: opts.density }));
  };
  const prepareGrid = (src, cols, rows, cell, opts) => {
    calls.grids.push(opts);
    return { cols, rows, cell, src };
  };
  const document = {
    createElement: () => ({
      width: 0,
      height: 0,
      getContext: () => ({ createImageData: (w, h) => ({ width: w, height: h }) }),
    }),
  };
  const layoutMap = new Function("MAP", "PLACES", "settle", "sources", "prepareGrid", "document", `${body}; return layoutMap;`)(
    MAP, [{}, {}], settle, sources, prepareGrid, document,
  );
  return { MAP, calls, layoutMap };
}

test("a density change at the same box size runs no settle", () => {
  const { MAP, calls, layoutMap } = harness();
  layoutMap(900, 520, 0.3);
  const { pos, frames, buf, win, off, img, grid } = MAP;
  MAP.frame = 4;
  layoutMap(900, 520, 0.85);
  assert.equal(calls.settle.length, 1, "the settle ran again for density alone");
  assert.equal(MAP.pos, pos, "settled positions were replaced");
  assert.equal(MAP.frames, frames, "arrival frames were dropped");
  assert.equal(MAP.frame, -1, "the arrival frame must repaint the new sources");
  assert.equal(MAP.buf, buf);
  assert.equal(MAP.win, win);
  assert.equal(MAP.off, off);
  assert.equal(MAP.img, img);
  assert.equal(MAP.density, 0.85);
  assert.equal(calls.sources.length, 2);
  assert.equal(calls.sources[1].density, 0.85);
  assert.equal(MAP.src[0].x, pos[0].x, "sources stand on the settled positions");
  assert.equal(calls.grids[1].reuse, grid, "the grid arrays are refilled, not reallocated");
});

test("a size change still settles from the scaled positions", () => {
  const { MAP, calls, layoutMap } = harness();
  layoutMap(900, 520, 0.3);
  const { pos, buf, off } = MAP;
  layoutMap(450, 260, 0.3);
  assert.equal(calls.settle.length, 2);
  assert.deepEqual(calls.settle[1].from, pos.map((p) => ({ x: p.x / 2, y: p.y / 2 })));
  assert.equal(calls.settle[1].record, 0);
  assert.equal(MAP.frames, null, "a resize ends the arrival replay");
  assert.notEqual(MAP.buf, buf, "buffers follow the new box");
  assert.notEqual(MAP.off, off);
  assert.equal(MAP.w, 450);
  assert.equal(MAP.h, 260);
});

test("the first layout settles with the arrival recorded", () => {
  const { MAP, calls, layoutMap } = harness();
  layoutMap(900, 520, 0.3);
  assert.equal(calls.settle.length, 1);
  assert.equal(calls.settle[0].from, null);
  assert.equal(calls.settle[0].record, 8);
  assert.ok(MAP.frames, "arrival frames are kept on the first layout");
  assert.equal(calls.grids[0].reuse, null);
});
