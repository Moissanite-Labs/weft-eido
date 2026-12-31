import test from "node:test";
import assert from "node:assert/strict";
import { extractPassages, extractSections, skeleton } from "../src/condense.js";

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
const sec2 = el("", { id: "s2", qs: { ":scope > h2": el("Other title") } });
const bare = el("", { id: "s1" });
const para = el("one two three four five", {
  closestMap: { "article.paper section": sec, section: sec },
});
const root = { querySelectorAll: (sel) => (sel.endsWith("section") ? [sec] : [para]) };
const root2 = { querySelectorAll: (sel) => (sel.endsWith("section") ? [sec, sec2] : [para]) };

test("a truthy non-string sectionId return throws in both helpers", () => {
  const bad = [123, true, {}, ["a", "b"], 10n, Symbol("s1")];
  for (const value of bad) {
    assert.throws(() => extractPassages(root, { sectionId: () => value }), /sectionId must return/, String(value));
    assert.throws(() => extractSections(root, { sectionId: () => value }), /sectionId must return/, String(value));
  }
  assert.throws(() => extractPassages(root, { sectionId: async () => "s1" }), /sectionId must return/);
  assert.throws(() => extractSections(root, { sectionId: async () => "s1" }), /sectionId must return/);
  assert.equal(extractPassages(root, { sectionId: (e) => e.id })[0].section, "s1");
  assert.equal(extractSections(root, { sectionId: (e) => e.id })[0].id, "s1");
});

test("a blank sectionId return throws and a falsy return means no section", () => {
  assert.throws(() => extractPassages(root, { sectionId: () => "  " }), /sectionId must return/);
  assert.throws(() => extractSections(root, { sectionId: () => "  " }), /sectionId must return/);
  for (const value of ["", null, undefined, false, 0, NaN]) {
    assert.equal(extractPassages(root, { sectionId: () => value })[0].section, null, String(value));
    assert.equal(extractSections(root, { sectionId: () => value }).length, 0, String(value));
  }
});

test("extractSections refuses a duplicate returned id", () => {
  assert.throws(() => extractSections(root2, { sectionId: () => "same" }), /duplicate section id: same/);
  assert.deepEqual(extractSections(root2).map((s) => s.id), ["s1", "s2"]);
  const withBare = { querySelectorAll: () => [sec, bare] };
  assert.equal(extractSections(withBare).length, 1);
});

test("skeleton refuses a bad or duplicate section id instead of overwriting", () => {
  for (const id of [123, true, {}, "", "  ", Symbol("s1")]) {
    assert.throws(() => skeleton([], [{ id, title: "T" }]), /skeleton section id/, String(id));
  }
  assert.throws(
    () => skeleton([], [{ id: "same", title: "One" }, { id: "same", title: "Two" }]),
    /duplicate section id: same/,
  );
  const data = skeleton([], [{ id: "s1", title: "One" }, { id: "s2", title: "Two" }]);
  assert.deepEqual(Object.keys(data.headings), ["s1", "s2"]);
  assert.deepEqual(data.source.sections, { s1: "One", s2: "Two" });
});
