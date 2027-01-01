import test from "node:test";
import assert from "node:assert/strict";
import { setupCondense } from "../src/condense.js";

// No document in Node: valid options return null, bad options throw first.
delete globalThis.document;
const data = { blocks: {} };
const reading = { blocks: [] };
const setup = (options) => setupCondense(data, reading, options);

test("options must be a plain object with known keys", () => {
  assert.equal(setup(), null);
  assert.equal(setup({}), null);
  for (const bad of [null, "x", [], 123, () => {}]) {
    assert.throws(() => setup(bad), /options must be a plain object/);
  }
  assert.throws(() => setup({ panels: false }), /unknown option: panels/);
  assert.throws(() => setup({ eli55: false }), /unknown option: eli55/);
});

test("boolean, params, storage, noun, and callback options carry their types", () => {
  assert.throws(() => setup({ eli5: "false" }), /eli5 must be a boolean/);
  assert.throws(() => setup({ params: "false" }), /params must be a boolean or a URLSearchParams/);
  assert.throws(() => setup({ params: {} }), /params must be a boolean or a URLSearchParams/);
  assert.throws(() => setup({ storage: 123 }), /storage must be false or a non-empty string/);
  assert.throws(() => setup({ storage: true }), /storage must be false or a non-empty string/);
  assert.throws(() => setup({ storage: "" }), /storage must be false or a non-empty string/);
  assert.throws(() => setup({ noun: 123 }), /noun must be a non-empty string/);
  assert.throws(() => setup({ noun: {} }), /noun must be a non-empty string/);
  assert.throws(() => setup({ noun: "" }), /noun must be a non-empty string/);
  assert.throws(() => setup({ sectionId: "id" }), /sectionId must be a function/);
  assert.equal(setup({ eli5: false, panel: false, storage: false, params: false }), null);
  assert.equal(setup({ params: new URLSearchParams("condense=2"), noun: "page" }), null);
  assert.equal(setup({ storage: "my-condense", sectionId: (el) => el.id }), null);
});

test("selector options carry their types, with empty article and header allowed", () => {
  assert.throws(() => setup({ article: 123 }), /article must be a string/);
  assert.throws(() => setup({ header: 123 }), /header must be a string/);
  assert.throws(() => setup({ sections: null }), /sections must be a non-empty string/);
  assert.throws(() => setup({ sections: "  " }), /sections must be a non-empty string/);
  assert.throws(() => setup({ heading: 123 }), /heading must be a non-empty string/);
  assert.equal(setup({ article: "", header: "", sections: "section", heading: ":scope > h2" }), null);
});

test("root, scroller, and panel must carry element shapes", () => {
  globalThis.Element = class Element {};
  const el = new globalThis.Element();
  assert.throws(() => setup({ root: "box" }), /root must be an element or document/);
  assert.throws(() => setup({ root: 123 }), /root must be an element or document/);
  assert.throws(() => setup({ scroller: "box" }), /scroller must be an element/);
  assert.throws(() => setup({ panel: 123 }), /panel must be a boolean or an element/);
  assert.throws(() => setup({ panel: "false" }), /panel must be a boolean or an element/);
  assert.equal(setup({ root: { querySelectorAll: () => [] } }), null);
  assert.equal(setup({ root: null, scroller: null, panel: true }), null);
  assert.equal(setup({ root: el, scroller: el, panel: el }), null);
  delete globalThis.Element;
});
