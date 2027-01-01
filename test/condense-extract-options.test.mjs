import test from "node:test";
import assert from "node:assert/strict";
import { extractPassages, extractSections } from "../src/condense.js";

// Stand-in elements: closest and querySelector answer by exact selector string.
function el(text, { id = "", closestMap = {}, qs = null } = {}) {
  return {
    textContent: text, id,
    classList: { contains: () => false },
    closest: (sel) => closestMap[sel] ?? null,
    querySelector: (sel) => (qs && sel in qs ? qs[sel] : null),
  };
}
const sec = el("", { id: "s1", qs: { ":scope > h2": el("Title here") } });
const para = el("one two three four five", {
  closestMap: { "article.paper section": sec, section: sec },
});
const root = { querySelectorAll: (sel) => (sel.endsWith("section") ? [sec] : [para]) };

test("options must be a plain object with known keys for each helper", () => {
  assert.equal(extractPassages(root).length, 1);
  assert.equal(extractSections(root).length, 1);
  for (const bad of [null, "x", [], 123]) {
    assert.throws(() => extractPassages(root, bad), /options must be a plain object/);
    assert.throws(() => extractSections(root, bad), /options must be a plain object/);
  }
  assert.throws(() => extractPassages(root, { minWord: 99 }), /unknown option: minWord/);
  assert.throws(() => extractSections(root, { headings: "h3" }), /unknown option: headings/);
  assert.throws(() => extractSections(root, { minWords: 2 }), /unknown option: minWords/);
});

test("minWords, sectionId, and selector options carry their types", () => {
  for (const bad of ["99", NaN, null, -1, 2.5, Infinity]) {
    assert.throws(() => extractPassages(root, { minWords: bad }), /minWords must be an integer/);
  }
  assert.throws(() => extractPassages(root, { sectionId: "id" }), /sectionId must be a function/);
  assert.throws(() => extractSections(root, { sectionId: "id" }), /sectionId must be a function/);
  assert.throws(() => extractPassages(root, { article: 123 }), /article must be a string/);
  assert.throws(() => extractSections(root, { article: null }), /article must be a string/);
  assert.throws(() => extractSections(root, { sections: null }), /sections must be a non-empty string/);
  assert.throws(() => extractSections(root, { heading: 123 }), /heading must be a non-empty string/);
  assert.throws(() => extractSections(root, { heading: "" }), /heading must be a non-empty string/);
  assert.equal(extractPassages(root, { minWords: 0, article: "" })[0].section, "s1");
  assert.equal(extractSections(root, { article: "", sectionId: (e) => e.id })[0].id, "s1");
});

test("blocks and skip carry their shapes, with skip off still allowed", () => {
  for (const bad of [123, null, "", "  ", {}]) {
    assert.throws(() => extractPassages(root, { blocks: bad }), /blocks must be/);
  }
  for (const bad of [123, true, {}]) {
    assert.throws(() => extractPassages(root, { skip: bad }), /skip must be/);
  }
  assert.equal(extractPassages(root, { blocks: "p" }).length, 1);
  assert.equal(extractPassages(root, { blocks: [para] }).length, 1);
  assert.equal(extractPassages(root, { skip: false }).length, 1);
  assert.equal(extractPassages(root, { skip: null }).length, 1);
  assert.equal(extractPassages(root, { skip: "" }).length, 1);
});

test("root must carry a querySelectorAll method", () => {
  for (const bad of [null, "box", 123, {}]) {
    assert.throws(() => extractPassages(bad), /root must be an element or document/);
    assert.throws(() => extractSections(bad), /root must be an element or document/);
  }
  assert.equal(extractPassages(root, {}).length, 1);
  assert.equal(extractSections({ querySelectorAll: () => [] }).length, 0);
});
