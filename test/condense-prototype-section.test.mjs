import assert from "node:assert/strict";
import test from "node:test";
import { skeleton, validateCondensed } from "../src/condense.js";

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
