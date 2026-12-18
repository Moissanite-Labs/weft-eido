// The guard helpers read pages the way a browser does. Each case here is
// one the old substring patterns in site.test.mjs and ecosystem.test.mjs
// read the other way.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { cssViolations, htmlTags, isExternal, jsRefs, resolvesToFile, srcsetRefs, urlRefs, workflowUses } from "./helpers/site-guards.mjs";

test("links are read in every quoting form, and only from real tags", () => {
  const html = [
    `<a href='one.html'>1</a>`,
    `<a href=two.html>2</a>`,
    `<A HREF="three.html">3</A>`,
    `<a data-href="not-a-link.html">4</a>`,
    `<!-- <a href="comment.html">5</a> -->`,
    `<script>const s = '<a href="script.html">';</script>`,
    `<a href="a.html?x=1&amp;y=2">6</a>`,
    `<a href="first.html" href="second.html">7</a>`,
    `<form action="send.html"><button formaction='alt.html'>go</button></form>`,
    `<video poster="cover.jpg"></video>`,
    `<meta http-equiv="refresh" content="0; url=next.html">`,
    `<code data-src="shown.js"></code>`,
  ].join("\n");
  assert.deepEqual(urlRefs(htmlTags(html)), [
    "one.html", "two.html", "three.html", "a.html?x=1&y=2", "first.html",
    "send.html", "alt.html", "cover.jpg", "next.html", "shown.js",
  ]);
});

test("srcset candidates split on descriptors, not data commas", () => {
  assert.deepEqual(srcsetRefs("a.png 1x, b.png 2x"), ["a.png", "b.png"]);
  assert.deepEqual(srcsetRefs("wide.png 800w, narrow.png 400w"), ["wide.png", "narrow.png"]);
  assert.deepEqual(srcsetRefs("data:image/png;base64,iVBORw0KGgo= 1x, c.png 2x"),
    ["data:image/png;base64,iVBORw0KGgo=", "c.png"]);
  assert.deepEqual(urlRefs(htmlTags(`<img srcset='x.png 1x, y.png 2x'>`)), ["x.png", "y.png"]);
});

test("title and main come from tags, not comments", () => {
  const commented = htmlTags(`<!-- <title>Fake</title><main id="main"> -->`);
  assert.equal(commented.length, 0);
  const real = htmlTags(`<title>Real &amp; true</title><main id='main'></main>`);
  assert.equal(real[0].text, "Real & true");
  assert.equal(real[1].attrs.get("id"), "main");
});

test("imports and fetches are read in every quote form", () => {
  const js = [
    `import a from "./a.js";`,
    `import b from './b.js';`,
    `import "./side.js";`,
    "import(`./dyn.js`);",
    `const data = await fetch("./data.json");`,
    `loadCondensed('demo.json');`,
    `import c from "bare-package";`,
    "fetch(`./tpl-${name}.json`);",
  ].join("\n");
  assert.deepEqual(jsRefs(js), ["./a.js", "./b.js", "./side.js", "./dyn.js", "./data.json", "demo.json"]);
});

test("style bans read what the CSS parser reads", () => {
  for (const bad of ["width:10PX", "@MEDIA (min-width:1em){}", "position : fixed", "POSITION:FIXED", String.raw`width:10p\78`]) {
    assert.equal(cssViolations(bad).length, 1, bad);
  }
  for (const good of ["/* was 10px */ width:1em", 'content:"position:fixed"', "position:relative", "width:.5em"]) {
    assert.deepEqual(cssViolations(good), [], good);
  }
});

test("workflow uses lines skip comments and quotes", () => {
  const yaml = [
    "# uses: actions/checkout@v4",
    "steps:",
    "  - uses: actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1 # v7.0.1",
    '  - uses: "actions/setup-node@49933ea5288caeca8642d1e84afbd3f7d6820020" # v4.4.0',
    "  - run: echo uses: not-an-action",
  ].join("\n");
  assert.deepEqual(workflowUses(yaml), [
    { ref: "actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1", comment: "# v7.0.1" },
    { ref: "actions/setup-node@49933ea5288caeca8642d1e84afbd3f7d6820020", comment: "# v4.4.0" },
  ]);
});

test("file resolution stays inside the repo, decoded and followed", () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "site-guards-"));
  const repo = path.join(root, "weft-eido");
  const evil = path.join(root, "weft-eido-evil");
  fs.mkdirSync(path.join(repo, "site"), { recursive: true });
  fs.mkdirSync(evil, { recursive: true });
  fs.writeFileSync(path.join(repo, "site", "my page.html"), "x");
  fs.writeFileSync(path.join(evil, "secret.html"), "x");
  fs.symlinkSync(path.join(evil, "secret.html"), path.join(repo, "site", "linked.html"));
  const from = path.join(repo, "site", "index.html");
  assert.equal(resolvesToFile(repo, from, "my%20page.html"), true);
  assert.equal(resolvesToFile(repo, from, "../../weft-eido-evil/secret.html"), false);
  assert.equal(resolvesToFile(repo, from, "linked.html"), false);
  assert.equal(resolvesToFile(repo, from, "my%zzpage.html"), false);
  assert.equal(resolvesToFile(repo, from, "missing.html"), false);
  fs.rmSync(root, { recursive: true, force: true });
});

test("external references allow leading space and any scheme case", () => {
  assert.equal(isExternal(" https://example.com"), true);
  assert.equal(isExternal("HTTPS://example.com"), true);
  assert.equal(isExternal("//example.com/x"), true);
  assert.equal(isExternal("page.html"), false);
});
