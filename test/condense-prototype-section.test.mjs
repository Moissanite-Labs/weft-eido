import assert from "node:assert/strict";
import test from "node:test";
import { canFoldSection, skeleton, validateCondensed } from "../src/condense.js";

const HEADS = ["One", "Two", "Three", "Four", "Five"];
const PROTOTYPE_IDS = ["toString", "constructor", "hasOwnProperty", "valueOf", "__proto__"];

test("a prototype-named section with no summary reports the missing groups", () => {
  for (const id of PROTOTYPE_IDS) {
    const data = { blocks: {}, headings: { [id]: HEADS }, tldr: {}, eli5: {} };
    assert.deepEqual(validateCondensed(data), [
      `section ${id}: has headings but needs headings, tldr and eli5 to fold`,
    ]);
  }
});

test("strict mode reports the missing summary for a prototype-named section", () => {
  for (const id of PROTOTYPE_IDS) {
    const data = { blocks: {}, headings: { [id]: HEADS }, tldr: {}, eli5: {} };
    const problems = validateCondensed(data, {
      strict: true,
      against: { passages: [], sectionIds: [id] },
    });
    assert.ok(problems.includes(`section ${id}: no summary (it will not fold)`), problems.join("; "));
  }
});

test("the skeleton keeps a __proto__ section as its own entry", () => {
  const sk = skeleton([], [{ id: "__proto__", title: "Proto" }, { id: "intro", title: "Intro" }]);
  for (const group of [sk.headings, sk.tldr, sk.eli5, sk.source.sections]) {
    assert.deepEqual(Object.keys(group).sort(), ["__proto__", "intro"]);
  }
  const roundTrip = JSON.parse(JSON.stringify(sk));
  assert.deepEqual(roundTrip.headings["__proto__"], ["", "", "", "", ""]);
  assert.equal(roundTrip.tldr["__proto__"], "");
  assert.equal(roundTrip.source.sections["__proto__"], "Proto");
});

test("a full prototype-named section still validates clean", () => {
  for (const id of PROTOTYPE_IDS) {
    const data = {
      blocks: {},
      headings: { [id]: HEADS },
      tldr: { [id]: "Short summary." },
      eli5: { [id]: "Plain words." },
    };
    assert.deepEqual(validateCondensed(data), []);
    assert.deepEqual(
      validateCondensed(data, { strict: true, against: { passages: [], sectionIds: [id] } }),
      [],
    );
  }
});

test("a prototype-named section with nothing written cannot fold", () => {
  for (const id of PROTOTYPE_IDS) {
    assert.equal(canFoldSection({ headings: {}, tldr: {}, eli5: {} }, id), false, id);
    assert.equal(canFoldSection({ headings: { [id]: HEADS }, tldr: {}, eli5: {} }, id), false, id);
  }
});

test("a prototype-named section with written entries can fold", () => {
  for (const id of PROTOTYPE_IDS) {
    const data = {
      headings: { [id]: HEADS },
      tldr: { [id]: "Short summary." },
      eli5: { [id]: "Plain words." },
    };
    assert.equal(canFoldSection(data, id), true, id);
  }
});

test("the fold check needs each written group of its own", () => {
  const full = { headings: { intro: HEADS }, tldr: { intro: "Short." }, eli5: { intro: "Plain." } };
  assert.equal(canFoldSection(full, "intro"), true);
  assert.equal(canFoldSection({ ...full, headings: { intro: HEADS.slice(0, 4) } }, "intro"), false);
  assert.equal(canFoldSection({ ...full, tldr: { intro: "" } }, "intro"), false);
  assert.equal(canFoldSection({ ...full, eli5: {} }, "intro"), false);
  assert.equal(canFoldSection({ ...full, eli5: {} }, "intro", { eli5: false }), true);
  assert.equal(canFoldSection(full, ""), false);
  assert.equal(canFoldSection(null, "intro"), false);
  // An inherited summary is not a written one, even when it reads as valid.
  const inherited = { headings: full.headings, tldr: Object.create({ intro: "Short." }), eli5: full.eli5 };
  assert.equal(canFoldSection(inherited, "intro"), false);
});
