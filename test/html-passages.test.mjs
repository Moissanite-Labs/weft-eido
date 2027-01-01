// The Node stand-in must find the same passages a browser would, or the
// condensed-variant checks in site.test.mjs pass over a passage they never saw.
import { test } from "node:test";
import assert from "node:assert/strict";
import { parseHtml, decodeEntities } from "./helpers/html-passages.mjs";

const main = (inner) => `<main>${inner}</main>`;
const texts = (html, opts) => parseHtml(html, opts).passages.map((p) => p.text);

test("omitted </p> and </li> end tags keep every passage", () => {
  assert.deepEqual(texts(main("<p>one two three four<p>five six seven eight")), [
    "one two three four",
    "five six seven eight",
  ]);
  assert.deepEqual(texts(main("<ul><li>one two three four<li>five six seven eight</ul>")), [
    "one two three four",
    "five six seven eight",
  ]);
  assert.deepEqual(texts(main("<p>one two three four<div>five six seven eight</div>")), ["one two three four"]);
  assert.deepEqual(texts("<main><p>one two three four"), ["one two three four"]);
  assert.deepEqual(texts(main("<p/>one two three four")), ["one two three four"]);
});

test("attributes are read by exact name, in every quoting form", () => {
  const { passages, sections } = parseHtml(main(
    `<article class='paper'><section data-id="wrong" id=s1><h2>Title here</h2><p>one two three four</p></section></article>`,
  ));
  assert.deepEqual(sections, [{ id: "s1", title: "Title here" }]);
  assert.equal(passages[0].section, "s1");
  const abs = parseHtml(main(
    `<article data-class="paper"><section id="s2"><h2>Title here</h2><p>one two three four</p></section></article>`,
  ));
  assert.deepEqual(abs.sections, []);
  assert.equal(abs.passages[0].section, null);
});

test("the skip marker is an attribute, not text inside another attribute", () => {
  assert.deepEqual(texts(main(`<p title="data-eido-skip">one two three four</p>`)), ["one two three four"]);
  assert.deepEqual(texts(main(`<p data-eido-skip-note="x">one two three four</p>`)), ["one two three four"]);
  assert.deepEqual(texts(main(`<p data-eido-skip>one two three four</p><p>five six seven eight</p>`)), ["five six seven eight"]);
  assert.deepEqual(texts(main(`<div class="cx-sum"><p>one two three four</p></div>`)), []);
});

test("tag-like text inside script and style is text, not markup", () => {
  assert.deepEqual(
    texts(main(`<p>one two three four</p><script>var s = "</p><p>fake fake fake fake";</script><p>five six seven eight</p>`)),
    ["one two three four", "five six seven eight"],
  );
  assert.deepEqual(
    texts(main(`<p>one two three four</p><style>.x { content: "<p>fake fake fake fake</p>"; }</style><p>five six seven eight</p>`)),
    ["one two three four", "five six seven eight"],
  );
  assert.deepEqual(
    texts(main(`<p>one two three four <script>var s = "</p><p>fake fake fake fake";</script> five six</p>`)),
    [`one two three four var s = "</p><p>fake fake fake fake"; five six`],
  );
});

test("character references decode as a browser decodes them", () => {
  assert.equal(decodeEntities("&copy; &rarr; &alpha;"), "© → α");
  assert.equal(decodeEntities("fish &amp chips"), "fish & chips");
  assert.equal(decodeEntities("&#0; &#xD800; &#x110000;"), "� � �");
  assert.equal(decodeEntities("&#150;"), "–");
  assert.throws(() => decodeEntities("&nosuchentity;"), /unknown character reference/);
  assert.throws(() => decodeEntities(null), TypeError);
  assert.deepEqual(texts(main("<p>one &copy; two three four</p>")), ["one © two three four"]);
});

test("bad inputs throw instead of returning an empty result", () => {
  assert.throws(() => parseHtml(null), TypeError);
  assert.throws(() => parseHtml(main("<p>one two three four</p>"), { minWords: NaN }), TypeError);
  assert.throws(() => parseHtml(main("<p>one two three four</p>"), { minWords: -1 }), TypeError);
  assert.throws(() => parseHtml(main("<p>one two three four</p>"), { headings: null }), TypeError);
  assert.throws(() => parseHtml(main("<p>one two three four</p>"), { headings: ["h2", 3] }), TypeError);
});

test("the first heading titles a section, even when it is empty", () => {
  const { sections } = parseHtml(main(
    `<article class="paper"><section id="s1"><h2></h2><h2>Second title</h2><p>one two three four</p></section></article>`,
  ));
  assert.deepEqual(sections, [{ id: "s1", title: "" }]);
});

test("ordinary pages keep their passages, sections and hashes", () => {
  const { passages, sections } = parseHtml(main(
    `<article class="paper"><section class="abstract"><h2>Abstract</h2><p>one two three four</p>` +
    `<ul><li>five six seven eight</li><li>nine ten</li></ul><pre><p>code code code code</p></pre></section></article>`,
  ));
  assert.deepEqual(sections, [{ id: "abstract", title: "Abstract" }]);
  assert.deepEqual(passages.map((p) => [p.text, p.words, p.section]), [
    ["one two three four", 4, "abstract"],
    ["five six seven eight", 4, "abstract"],
  ]);
  for (const p of passages) assert.match(p.hash, /^[0-9a-f]{8}$/);
});
