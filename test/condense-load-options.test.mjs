import assert from "node:assert/strict";
import test from "node:test";
import { loadCondensed } from "../src/condense.js";

const el = (textContent) => ({ textContent });
const good = el('{"blocks":{}}');

test("loadCondensed options must be a plain object with a boolean optional", async () => {
  await assert.rejects(loadCondensed(good, { optionl: false }), /unknown option: optionl/);
  await assert.rejects(loadCondensed(el("{"), { optional: "false" }), /optional must be a boolean/);
  await assert.rejects(loadCondensed(el("{"), { optional: 0 }), /optional must be a boolean/);
  await assert.rejects(loadCondensed(good, null), /options must be a plain object/);
  await assert.rejects(loadCondensed(good, "x"), /options must be a plain object/);
  await assert.rejects(loadCondensed(good, []), /options must be a plain object/);
  assert.deepEqual(await loadCondensed(good), { blocks: {} });
  assert.deepEqual(await loadCondensed(good, {}), { blocks: {} });
  assert.deepEqual(await loadCondensed(good, { optional: false }), { blocks: {} });
});

test("loadCondensed source shapes reject before any fetch", async () => {
  const calls = [];
  const realFetch = globalThis.fetch;
  globalThis.fetch = async (url) => {
    calls.push(String(url));
    return { ok: true, json: async () => ({ blocks: {} }) };
  };
  try {
    for (const source of [123, "", "  ", true, {}, [], { textContent: 123 }, { textContent: null }]) {
      await assert.rejects(loadCondensed(source), /source must be/, String(source));
    }
    assert.equal(calls.length, 0);
    assert.deepEqual(await loadCondensed("condensed.json"), { blocks: {} });
    assert.deepEqual(await loadCondensed(new URL("https://example.test/condensed.json")), { blocks: {} });
    assert.deepEqual(calls, ["condensed.json", "https://example.test/condensed.json"]);
  } finally {
    globalThis.fetch = realFetch;
  }
});

test("loadCondensed refuses data whose blocks is not an object", async () => {
  for (const text of ['{"blocks":null}', '{"blocks":[]}', '{"blocks":"x"}', "[]", "null", "{}"]) {
    assert.equal(await loadCondensed(el(text)), null, text);
    await assert.rejects(loadCondensed(el(text), { optional: false }), /condensed data has no blocks/, text);
  }
  assert.deepEqual(await loadCondensed(el('{"blocks":{"abcd1234":[]}}')), { blocks: { abcd1234: [] } });
});

test("loadCondensed fetch and parse failures keep the optional behaviour", async () => {
  assert.equal(await loadCondensed(el("{")), null);
  await assert.rejects(loadCondensed(el("{"), { optional: false }), SyntaxError);
  const realFetch = globalThis.fetch;
  globalThis.fetch = async () => ({ ok: false, status: 404, statusText: "Not Found" });
  try {
    assert.equal(await loadCondensed("missing.json"), null);
    await assert.rejects(loadCondensed("missing.json", { optional: false }), /condensed data: 404/);
  } finally {
    globalThis.fetch = realFetch;
  }
});
