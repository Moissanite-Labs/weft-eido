// Checks for the static site in site/: every module has a page, every local link resolves,
// and the condensed variants match the passages on the pages that use them.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { validateCondensed } from "../src/condense.js";
import { parseHtml } from "./helpers/html-passages.mjs";
import { htmlTags, isExternal, jsRefs, resolvesToFile as resolves, urlRefs, workflowUses } from "./helpers/site-guards.mjs";

const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const siteDir = path.join(repo, "site");

function walk(dir, out = []) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) walk(p, out);
    else out.push(p);
  }
  return out;
}
const files = walk(siteDir);
const htmlFiles = files.filter((f) => f.endsWith(".html"));

const resolvesToFile = (from, ref) => resolves(repo, from, ref);

test("every src module has a component page", () => {
  const modules = fs.readdirSync(path.join(repo, "src")).filter((f) => f.endsWith(".js")).map((f) => f.replace(/\.js$/, ""));
  assert.ok(modules.length >= 6, "expected the six modules");
  for (const m of modules) {
    assert.ok(fs.existsSync(path.join(siteDir, "components", `${m}.html`)), `site/components/${m}.html is missing`);
  }
  const index = fs.readFileSync(path.join(siteDir, "components", "index.html"), "utf8");
  const linked = new Set(urlRefs(htmlTags(index)));
  for (const m of modules) assert.ok(linked.has(`${m}.html`), `components/index.html does not link ${m}.html`);
});

test("every relative link target in site/**/*.html resolves to a file", () => {
  const bad = [];
  for (const f of htmlFiles) {
    const html = fs.readFileSync(f, "utf8");
    for (const ref of urlRefs(htmlTags(html))) {
      if (!ref || isExternal(ref)) continue;
      if (!resolvesToFile(f, ref)) bad.push(`${path.relative(repo, f)}: ${ref}`);
    }
  }
  assert.deepEqual(bad, []);
});

test("module imports and fetches in site pages and scripts resolve", () => {
  const bad = [];
  for (const f of files.filter((x) => /\.(html|js)$/.test(x))) {
    const text = fs.readFileSync(f, "utf8");
    for (const ref of jsRefs(text)) if (!resolvesToFile(f, ref)) bad.push(`${path.relative(repo, f)}: ${ref}`);
  }
  assert.deepEqual(bad, []);
});

test("each page preloads the modules behind its entry scripts, no more and no less", () => {
  // The modulepreload lists are written by hand in each page. Content stays
  // hidden until the runtime arrives, so a module missing from a list is
  // fetched late again, and a stale entry costs a wasted request.
  const rel = (f) => path.relative(repo, f);
  const resolve = (from, ref) => path.resolve(path.dirname(from), ref);
  const importRefs = (text) => [
    ...text.matchAll(/\bfrom\s+"(\.{1,2}\/[^"]+)"/g),
    ...text.matchAll(/\bimport\s*(?:\(\s*)?"(\.{1,2}\/[^"]+)"/g),
  ].map((m) => m[1]);
  for (const f of htmlFiles) {
    // Code shown on the page (inside <pre>) is an example, not something the page runs.
    const html = fs.readFileSync(f, "utf8").replace(/<pre[\s\S]*?<\/pre>/g, "");
    const preload = [...html.matchAll(/<link rel="modulepreload" href="([^"]+)"/g)].map((m) => resolve(f, m[1]));
    // Scripts named by a src tag are found in the markup and stay out of the
    // list. Modules an inline script imports are in the list, with everything
    // behind them.
    const entries = new Set([...html.matchAll(/<script[^>]+src="([^"]+)"/g)].map((m) => resolve(f, m[1])));
    const graph = new Set();
    const stack = [...entries, ...importRefs(html).map((r) => resolve(f, r))];
    while (stack.length) {
      const cur = stack.pop();
      if (graph.has(cur) || !fs.existsSync(cur)) continue;
      graph.add(cur);
      if (cur.endsWith(".js")) for (const r of importRefs(fs.readFileSync(cur, "utf8"))) stack.push(resolve(cur, r));
    }
    const expected = [...graph].filter((g) => !entries.has(g)).map(rel).sort();
    assert.deepEqual(preload.map(rel).sort(), expected, `${rel(f)} preload list does not match its import graph`);
  }
});

test("every page links the shared theme and loads without a missing asset", () => {
  for (const f of htmlFiles) {
    const tags = htmlTags(fs.readFileSync(f, "utf8"));
    assert.ok(tags.some((t) => t.name === "title" && t.text.trim()), `${f} needs a title`);
    assert.ok(tags.some((t) => t.name === "main" && t.attrs.get("id") === "main" && t.attrs.get("tabindex") === "-1"),
      `${f} needs a main landmark the skip link can land focus on`); // #103
    assert.ok(tags.some((t) => t.name === "link" && /(?:^|\/)assets\/site\.css$/.test((t.attrs.get("href") || "").split(/[?#]/)[0])), `${f} needs the site stylesheet`);
  }
});

function checkCondensed(jsonPath, htmlPath, headings) {
  const data = JSON.parse(fs.readFileSync(jsonPath, "utf8"));
  const { passages, sections } = parseHtml(fs.readFileSync(htmlPath, "utf8"), { headings });
  assert.ok(passages.length > 0, "found no passages");
  const problems = validateCondensed(data, { against: { passages, sectionIds: sections.map((s) => s.id) }, strict: true });
  assert.deepEqual(problems, []);
  for (const p of passages) assert.ok(p.hash in data.blocks, `no variants for passage ${p.hash}: ${p.text.slice(0, 50)}`);
}

test("site/condensed.json matches every passage on philosophy.html", () => {
  const json = path.join(siteDir, "condensed.json");
  assert.ok(fs.existsSync(json), "site/condensed.json is missing");
  checkCondensed(json, path.join(siteDir, "philosophy.html"), ["h2", "h3"]);
});

test("links inside condensed variants resolve", () => {
  const json = path.join(siteDir, "condensed.json");
  const data = JSON.parse(fs.readFileSync(json, "utf8"));
  const strings = [];
  (function collect(v) {
    if (typeof v === "string") strings.push(v);
    else if (Array.isArray(v)) v.forEach(collect);
    else if (v && typeof v === "object") Object.values(v).forEach(collect);
  })(data);
  const bad = [];
  for (const text of strings) {
    for (const ref of urlRefs(htmlTags(text))) {
      if (!isExternal(ref) && !resolvesToFile(path.join(siteDir, "philosophy.html"), ref)) bad.push(ref);
    }
  }
  assert.deepEqual(bad, []);
});

test("the demo data on the condense page is sound", () => {
  const json = path.join(siteDir, "assets", "condense-demo.json");
  const data = JSON.parse(fs.readFileSync(json, "utf8"));
  const { passages, sections } = parseHtml(fs.readFileSync(path.join(siteDir, "components", "condense.html"), "utf8"));
  const demoPassages = passages.filter((p) => p.section);
  const problems = validateCondensed(data, { against: { passages: demoPassages, sectionIds: sections.map((s) => s.id) } });
  assert.deepEqual(problems, []);
  for (const id of Object.keys(data.tldr)) assert.ok(sections.some((s) => s.id === id), `section ${id} is not in the demo article`);
});

test("the Pages workflow pins every action to a commit SHA", () => {
  const wf = fs.readFileSync(path.join(repo, ".github", "workflows", "pages.yml"), "utf8");
  const uses = workflowUses(wf);
  assert.ok(uses.length >= 4);
  for (const { ref, comment } of uses) {
    assert.match(ref, /@[0-9a-f]{40}$/, `${ref} is not pinned to a full SHA`);
    assert.match(comment || "", /# v\d/, `${ref} needs a # vX.Y.Z comment`);
  }
});

test("pages that import a reading module also link its stylesheet", () => {
  const needs = { "reading-weave.js": "reading-weave.css", "condense.js": "condense.css" };
  for (const f of htmlFiles) {
    const html = fs.readFileSync(f, "utf8");
    // Code shown on the page (inside <pre>) is an example, not something the page runs.
    const live = html.replace(/<pre[\s\S]*?<\/pre>/g, "");
    const refs = jsRefs(live);
    const links = urlRefs(htmlTags(live));
    for (const [js, css] of Object.entries(needs)) {
      if (!refs.some((r) => r.endsWith(`src/${js}`))) continue;
      assert.ok(links.some((r) => r.split(/[?#]/)[0].endsWith(`css/${css}`)), `${path.relative(repo, f)} imports ${js} but does not link ${css}`);
    }
  }
});

test("a display density change re-sizes the medium and wakes resting figures", () => {
  const loom = fs.readFileSync(path.join(siteDir, "assets", "loom.js"), "utf8");
  // The watch is a resolution query built from the current density, so it
  // fires when the density changes even if the CSS size does not.
  assert.match(loom, /matchMedia\(`\(resolution: \$\{window\.devicePixelRatio\}dppx\)`\)/);
  const watch = loom.match(/const watchDensity = \(\) => \{[\s\S]*?\n  \};/);
  assert.ok(watch, "watchDensity is defined in boot()");
  assert.match(watch[0], /sizeMedium\(\)/, "the medium re-reads the density");
  assert.match(watch[0], /for \(const s of scenes\) s\.dirty = true;/, "resting figures redraw at the new scale");
  assert.match(watch[0], /kick\(\)/, "the loop runs even if every figure was resting");
  assert.match(watch[0], /watchDensity\(\); \/\/ re-arm/, "the query re-arms at the new density");
  assert.match(loom, /\n  watchDensity\(\);\n/, "the watch starts at boot");
});

test("the scene wake list names every path that marks a figure dirty", () => {
  const loom = fs.readFileSync(path.join(siteDir, "assets", "loom.js"), "utf8");
  const comment = loom.match(/A settled figure rests until one of these wakes it:([\s\S]*?)That is the whole list\./);
  assert.ok(comment, "scene() states the wake list");
  const wakes = [
    ["invalidate()", /return \{ invalidate\(\) \{ s\.dirty = true; kick\(\); \} \};/],
    ["its own size changing", /new ResizeObserver[\s\S]*?measureScene\(s\); s\.dirty = true;/],
    ["the window resizing", /window\.addEventListener\("resize"[\s\S]*?for \(const s of scenes\) s\.dirty = true;/],
    ["a new palette", /function refreshPalette\(\) \{[\s\S]*?for \(const s of scenes\) s\.dirty = true;/],
    ["return to view", /if \(s\.visible\) \{ s\.dirty = true; kick\(\); \}/],
    ["reduced motion changing", /reducedMQ\.addEventListener[\s\S]*?for \(const s of scenes\) s\.dirty = true;/],
    ["the display density changing", /const watchDensity[\s\S]*?for \(const s of scenes\) s\.dirty = true;/],
  ];
  for (const [name, code] of wakes) {
    assert.ok(comment[1].replace(/\n \* /g, " ").includes(name), `the wake list names ${name}`);
    assert.match(loom, code, `${name} marks the figure dirty`);
  }
  // A new dirty marking is a new wake path. It belongs in the list above.
  assert.equal(loom.match(/s\.dirty = true/g).length, wakes.length);
});

test("a run of window resize events re-sizes the loom once, and unchanged sizes are not re-allocated", () => {
  const loom = fs.readFileSync(path.join(siteDir, "assets", "loom.js"), "utf8");
  // The handler coalesces events into one animation frame.
  const handler = loom.match(/let resizePending = false;[\s\S]*?\n  \}\);/);
  assert.ok(handler, "the resize handler keeps a pending flag");
  assert.match(handler[0], /if \(resizePending\) return;/, "later events in the same frame do no work");
  assert.match(handler[0], /requestAnimationFrame\(\(\) => \{/, "the re-size runs on the next frame");
  assert.match(handler[0], /resizePending = false;/, "the flag clears so the next run can schedule");
  assert.match(handler[0], /sizeMedium\(\); cacheColumns\(\); for \(const s of scenes\) s\.dirty = true; kick\(\);/, "the coalesced work is the old handler body");
  // Assigning a canvas size resets its bitmap, so the medium is assigned
  // only when the rounded backing size differs.
  assert.match(loom, /if \(medium\.width !== w \|\| medium\.height !== h\) \{ medium\.width = w; medium\.height = h; \}/);
  // The column tables depend on viewport width alone.
  assert.match(loom, /function cacheColumns\(\) \{\n  if \(S\.vw === columnsVw\) return;/);
});

test("view transitions stay off under reduced motion", () => {
  const css = fs.readFileSync(path.join(siteDir, "assets", "site.css"), "utf8");
  const live = css.replace(/\/\*[\s\S]*?\*\//g, "");
  const rules = [...live.matchAll(/@view-transition\b/g)];
  assert.ok(rules.length >= 1, "site.css should opt into view transitions");
  const guarded = live.match(/@media\s*\(prefers-reduced-motion:\s*no-preference\)\s*\{\s*@view-transition\s*\{[^}]*\}\s*\}/g) || [];
  assert.equal(guarded.length, rules.length, "every @view-transition rule needs a no-preference guard");
});

test("reduced motion holds without script in both site stylesheets", () => {
  // theme.js sets the reduced-motion class. Each class rule needs a mirror
  // under the media query, so the setting holds when theme.js is blocked
  // or fails, and the two copies cannot drift apart in silence (#85).
  for (const name of ["site.css", "ecosystem.css"]) {
    const css = fs.readFileSync(path.join(siteDir, "assets", name), "utf8")
      .replace(/\/\*[\s\S]*?\*\//g, "");
    const media = css.match(/@media \(prefers-reduced-motion: reduce\) \{([\s\S]*?)\n\}/);
    assert.ok(media, `${name} carries a reduced-motion media block`);
    const classRules = [...css.matchAll(/html\.reduced-motion( [^{]+)? \{ ([^}]+) \}/g)];
    assert.ok(classRules.length >= 1, `${name} carries reduced-motion class rules`);
    for (const [, rest, decl] of classRules) {
      const selector = rest ? rest.trim() : "html";
      assert.ok(
        media[1].includes(`${selector} { ${decl} }`),
        `${name} media block mirrors ${selector} { ${decl} }`,
      );
    }
    // No mirror without a class rule either, so a rule deleted from one
    // copy fails here instead of leaving a stray behind.
    const mirrors = [...media[1].matchAll(/([^{]+) \{ ([^}]+) \}/g)];
    assert.equal(mirrors.length, classRules.length, `${name} mirror count matches class rule count`);
  }
});

test("every motion rule in shipped CSS has a reduced-motion counterpart", () => {
  // Proposal 3 of #85. The view-transition guard above covers page changes.
  // This covers the rest of the motion in all four shipped stylesheets:
  // each live transition, animation, or smooth scroll needs a counterpart
  // for the same selector turning the same property off, in an
  // html.reduced-motion class rule or a prefers-reduced-motion block.
  // A counterpart with no live rule fails too, so neither side can drift.
  const sheets = [
    "site/assets/site.css",
    "site/assets/ecosystem.css",
    "css/condense.css",
    "css/reading-weave.css",
  ];
  // Split a selector list on top-level commas only.
  const splitSelectors = (list) => {
    const out = [];
    let depth = 0, quote = "", start = 0;
    for (let i = 0; i < list.length; i++) {
      const ch = list[i];
      if (quote) { if (ch === quote) quote = ""; }
      else if (ch === '"' || ch === "'") quote = ch;
      else if (ch === "(" || ch === "[") depth++;
      else if (ch === ")" || ch === "]") depth--;
      else if (ch === "," && depth === 0) { out.push(list.slice(start, i)); start = i + 1; }
    }
    out.push(list.slice(start));
    return out.map((s) => s.trim().replace(/\s+/g, " ")).filter(Boolean);
  };
  // A lone :is(...) stands for each selector inside it, as in the
  // html.reduced-motion :is(.btn, .chip) counterpart in site.css.
  const expand = (selector) => {
    const m = selector.match(/^:is\((.*)\)$/);
    return m ? splitSelectors(m[1]) : [selector];
  };
  // Cut out every block whose header matches, returning the block bodies
  // and the stylesheet with those blocks removed.
  const takeBlocks = (css, header) => {
    const bodies = [];
    let rest = css, m;
    while ((m = header.exec(rest))) {
      const open = m.index + m[0].length - 1;
      let depth = 0, close = -1;
      for (let i = open; i < rest.length; i++) {
        if (rest[i] === "{") depth++;
        else if (rest[i] === "}" && --depth === 0) { close = i; break; }
      }
      assert.ok(close > open, "stylesheet block closes");
      bodies.push(rest.slice(open + 1, close));
      rest = rest.slice(0, m.index) + rest.slice(close + 1);
      header.lastIndex = 0;
    }
    return [bodies, rest];
  };
  const rules = (css) => [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)]
    .map(([, selector, decl]) => [selector.trim(), decl])
    .filter(([selector]) => selector && !selector.startsWith("@"));
  // The motion properties a declaration block sets, split by whether the
  // values turn motion on or off.
  const motionProps = (decl) => {
    const on = [], off = [];
    for (const part of decl.split(";")) {
      const m = part.match(/^\s*(transition|animation)(-[a-z]+)?\s*:\s*(.+?)\s*$/);
      if (m) (m[3] === "none" ? off : on).push(m[1]);
      const scroll = part.match(/^\s*scroll-behavior\s*:\s*(.+?)\s*$/);
      if (scroll) (scroll[1] === "smooth" ? on : off).push("scroll-behavior");
    }
    return [on, off];
  };
  for (const sheet of sheets) {
    let css = fs.readFileSync(path.join(repo, sheet), "utf8")
      .replace(/\/\*[\s\S]*?\*\//g, "");
    const [reduced, afterReduced] = takeBlocks(
      css, /@media\s*\(prefers-reduced-motion:\s*reduce\)\s*\{/);
    // Motion inside a no-preference block is already guarded, print rules
    // never animate on screen, and keyframe steps set no motion property.
    [, css] = takeBlocks(afterReduced,
      /@media\s*\(prefers-reduced-motion:\s*no-preference\)\s*\{/);
    [, css] = takeBlocks(css, /@media\s+print\s*\{/);
    [, css] = takeBlocks(css, /@keyframes\s+[\w-]+\s*\{/);
    const live = new Set(), counterparts = new Set();
    const add = (set, selector, props) => {
      for (const s of splitSelectors(selector).flatMap(expand)) {
        for (const p of props) set.add(`${s} | ${p}`);
      }
    };
    for (const body of reduced) {
      for (const [selector, decl] of rules(body)) {
        add(counterparts, selector, motionProps(decl)[1]);
      }
    }
    for (const [selector, decl] of rules(css)) {
      const [on, off] = motionProps(decl);
      if (selector === "html.reduced-motion" || selector.startsWith("html.reduced-motion ")) {
        const target = selector === "html.reduced-motion"
          ? "html" : selector.slice("html.reduced-motion ".length);
        add(counterparts, target, off);
      } else {
        add(live, selector, on);
      }
    }
    assert.ok(live.size >= 1, `${sheet} carries live motion rules`);
    assert.deepEqual([...counterparts].sort(), [...live].sort(),
      `${sheet}: every motion rule needs a reduced-motion counterpart, and no counterpart stands alone`);
  }
});

test("print uses the light palette and hides screen chrome", () => {
  const css = fs.readFileSync(path.join(siteDir, "assets", "site.css"), "utf8");
  const print = css.match(/@media print \{([\s\S]*)\}\s*$/);
  assert.ok(print, "site.css carries a print block");
  // Dark-theme ink is near-white and browsers drop backgrounds in print,
  // so the print block must restate the light ink and ground values.
  assert.match(print[1], /--ink:\s*oklch\(0\.245 /, "print ink is the light value");
  assert.match(print[1], /--bg:\s*oklch\(0\.972 /, "print ground is the light value");
  assert.match(print[1], /color-scheme:\s*light/, "print colour scheme is light");
  for (const sel of [".skip", ".weft-nav", ".controls", "button", "input", ".medium"]) {
    assert.ok(print[1].includes(sel), `print hides ${sel}`);
  }
});

test("forced colours keep control edges and pressed state", () => {
  const css = fs.readFileSync(path.join(siteDir, "assets", "site.css"), "utf8");
  const forced = css.match(/@media \(forced-colors: active\) \{([\s\S]*?)\n\}/);
  assert.ok(forced, "site.css carries a forced-colours block");
  // Forced colours mode drops box shadows, and the pill edge is an inset
  // shadow, so controls need a real border in a system colour.
  assert.match(forced[1], /\.btn[^}]*border: var\(--hair\) solid ButtonText/, "controls keep an edge");
  // Pressed state is background and shadow colour only outside this block.
  assert.match(forced[1], /aria-pressed="true"[^}]*border: calc\(2 \* var\(--hair\)\) solid Highlight/, "pressed state stays visible");
  // Selection must not take the outline, or a focused selected control
  // looks the same as an unfocused one. Focus keeps its outer outline.
  assert.doesNotMatch(forced[1], /aria-pressed="true"[^}]*outline/, "selected rule leaves the outline to focus");
  assert.match(forced[1], /:focus-visible \{[^}]*outline: 0\.125rem solid Highlight;[^}]*outline-offset: 0\.2rem/, "focus keeps a distinct outer outline");
  assert.match(forced[1], /\.segmented button\.is-active/, "active segmented button stays visible");
  assert.match(forced[1], /th, td[^}]*border-block-end: var\(--hair\) solid CanvasText/, "table rows keep a line");
});

test("more contrast strengthens muted text, lines, and links", () => {
  const css = fs.readFileSync(path.join(siteDir, "assets", "site.css"), "utf8");
  const block = css.match(/@media \(prefers-contrast: more\) \{([\s\S]*?)\n\}/);
  assert.ok(block, "site.css carries a prefers-contrast block");
  // Both themes need their own values: dark muted steps up in lightness,
  // light muted steps down, and the light hairlines gain opacity.
  assert.match(block[1], /--muted:\s*oklch\(0\.82 /, "dark muted steps up");
  assert.match(block[1], /:root\[data-theme="light"\][^}]*--muted:\s*oklch\(0\.38 /, "light muted steps down");
  assert.match(block[1], /--line:\s*oklch\(0\.245 0\.045 var\(--h-ink\) \/ 0\.4\)/, "light hairlines gain opacity");
  assert.match(block[1], /a \{[^}]*text-decoration-color: currentColor/, "link underlines take the link colour");
});

test("the browser bar follows the resolved theme", () => {
  // Every page states the dark ground, which is also the no-script theme,
  // and loads theme.js after the tag so it can correct the tag pre-paint.
  for (const f of htmlFiles) {
    const html = fs.readFileSync(f, "utf8");
    const tag = html.indexOf('<meta name="theme-color" content="#070f19">');
    assert.ok(tag >= 0, `${path.relative(repo, f)} states the dark theme colour`);
    assert.ok(tag < html.indexOf("assets/theme.js"), `${path.relative(repo, f)} states it before theme.js`);
  }
  // Both scripts write the same pair, so a stored choice that disagrees
  // with the system still gets the bar that matches the page.
  for (const name of ["theme.js", "loom.js"]) {
    const js = fs.readFileSync(path.join(siteDir, "assets", name), "utf8");
    assert.match(js, /meta\[name="theme-color"\]/, `${name} finds the tag`);
    assert.ok(js.includes('"#faf5eb"'), `${name} writes the light ground`);
    assert.ok(js.includes('"#070f19"'), `${name} writes the dark ground`);
  }
});

test("sliders state the printed value, not the raw number", () => {
  // Every range input except the seek bars has an output a script can
  // find, by for or by data-range-output. The seek bars carry data-seek
  // and no output.
  let labelled = 0;
  for (const f of htmlFiles) {
    const html = fs.readFileSync(f, "utf8");
    for (const m of html.matchAll(/<input[^>]*type="range"[^>]*>/g)) {
      const tag = m[0];
      if (tag.includes("data-seek")) continue;
      const id = tag.match(/\bid="([^"]+)"/)?.[1];
      const range = tag.match(/\bdata-range="([^"]+)"/)?.[1];
      const found = (id && new RegExp(`<output[^>]*\\bfor="${id}"`).test(html))
        || (range && html.includes(`data-range-output="${range}"`));
      assert.ok(found, `${path.relative(repo, f)}: slider ${id || range} has a findable output`);
      labelled += 1;
    }
  }
  assert.equal(labelled, 15, "15 labelled sliders carry an output");
  // loom.js copies the output text into aria-valuetext and keeps copying
  // it when a page script rewrites the output.
  const js = fs.readFileSync(path.join(siteDir, "assets", "loom.js"), "utf8");
  assert.match(js, /output\[for=/, "loom finds outputs by for");
  assert.match(js, /output\[data-range-output=/, "loom finds explainer outputs");
  assert.match(js, /setAttribute\("aria-valuetext"/, "loom states the printed value");
  assert.match(js, /removeAttribute\("aria-valuetext"\)/, "an empty output states nothing extra");
  assert.match(js, /new MutationObserver\(sync\)/, "later output writes follow");
  assert.match(js, /\n  initRangeText\(\);/, "the sync runs at boot");
});

test("the probe figures move from the keyboard", () => {
  // The roughness and tongues probes have no slider, so the canvas itself
  // takes focus and the arrow keys move the same probe the pointer sets.
  const html = fs.readFileSync(path.join(siteDir, "causal-harmonic", "index.html"), "utf8");
  for (const id of ["rough-stage", "tongue-stage"]) {
    const tag = html.match(new RegExp(`<canvas[^>]*id="${id}"[^>]*>`))?.[0] || "";
    assert.match(tag, /tabindex="0"/, `${id} takes keyboard focus`);
    assert.match(tag, /arrow keys to move the probe/, `${id} label says how to move the probe`);
  }
  const js = fs.readFileSync(path.join(siteDir, "assets", "harmonic.js"), "utf8");
  assert.equal((js.match(/canvas\.addEventListener\("keydown"/g) || []).length, 2, "both probes handle keys");
  assert.match(js, /probe \?\? 1\.5/, "roughness keys start from the resting probe");
  assert.match(js, /ArrowUp: \[0, step\]/, "tongues keys move coupling as well as drive");
  assert.match(js, /ev\.shiftKey \? 0\.1 : 0\.01/, "shift takes the coarse step");
});

test("controls a hand aims at floor at 2.75rem tall", () => {
  // 2.75rem is 44 pixels at the default root size. Every button class,
  // the nav links, and the sliders carry that floor, and no smaller
  // floor returns for them. The .preview .chip demo rule is not a
  // control on a static page and keeps its own size.
  const css = fs.readFileSync(path.join(siteDir, "assets", "site.css"), "utf8");
  for (const sel of [".weft-nav a", ".weft-nav .theme", ".btn, .chip", ".copy", ".segmented button"]) {
    const esc = sel.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    assert.match(css, new RegExp(`${esc} \\{[^}]*min-block-size: 2\\.75rem`), `${sel} floors at 2.75rem`);
  }
  assert.match(css, /input\[type="range"\] \{[^}]*min-block-size: 2\.75rem/, "sliders floor at 2.75rem");
  assert.doesNotMatch(css, /\.btn\.small, \.chip \{[^}]*min-block-size/, "small buttons keep the shared floor");
  for (const small of ["2.5rem", "2.1rem", "1.9rem", "1.75rem"]) {
    assert.ok(!css.includes(`min-block-size: ${small}`), `no ${small} floor returns`);
  }
});

test("a labelled control answers to the word it shows", () => {
  // WCAG 2.5.3, Label in Name: where a control shows text and carries an
  // aria-label, the name contains that text, so voice control can say
  // the visible words. The theme button showed "auto" while its name
  // said "Theme: system", and no spoken "auto" could reach it.
  let labelled = 0;
  for (const f of htmlFiles) {
    const html = fs.readFileSync(f, "utf8");
    for (const m of html.matchAll(/<(button|a)\b([^>]*)>(.*?)<\/\1>/gs)) {
      const label = m[2].match(/aria-label="([^"]*)"/)?.[1];
      if (!label) continue;
      labelled++;
      const shown = m[3].replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
      if (!shown) continue;
      assert.ok(
        label.toLowerCase().includes(shown.toLowerCase()),
        `${path.relative(repo, f)}: name "${label}" contains shown text "${shown}"`,
      );
      if (m[2].includes("data-theme-toggle")) {
        assert.ok(label.toLowerCase().startsWith(shown.toLowerCase()), `${path.relative(repo, f)}: theme name starts with "${shown}"`);
      }
    }
  }
  assert.equal(labelled, 36, "17 theme buttons, 17 home links, and 2 player buttons carry a label");
  const js = fs.readFileSync(path.join(siteDir, "assets", "loom.js"), "utf8");
  assert.match(js, /const shown = pref === "system" \? "auto" : pref;/, "loom names the shown word");
  assert.match(js, /btn\.textContent = shown;/, "the button shows that word");
  assert.match(js, /`\$\{shown\} theme\. Activate to change\.`/, "the name starts with that word");
  assert.ok(!js.includes("Theme: ${pref}"), "the old name does not return");
});

test("the skip link lands focus on main", () => {
  // Every page opens with a skip link to #main. A fragment jump scrolls
  // to a plain <main>, but focus itself needs a focusable target, or
  // some browser and screen reader pairs leave the reader at the top
  // and the next Tab walks the nav the link was meant to bypass.
  // tabindex="-1" takes focus without joining the tab order, and the
  // container carries no outline of its own: it is a landing place,
  // not a control, and the next Tab shows where the reader is.
  let skips = 0;
  for (const f of htmlFiles) {
    const html = fs.readFileSync(f, "utf8");
    assert.match(html, /<a class="skip" href="#main">Skip to content<\/a>/, `${path.relative(repo, f)}: skip link points at main`);
    assert.match(html, /<main id="main" tabindex="-1">/, `${path.relative(repo, f)}: main takes the focus the skip link sends`);
    skips++;
  }
  assert.equal(skips, 17, "all 17 pages carry the skip link and its target");
  const css = fs.readFileSync(path.join(siteDir, "assets", "site.css"), "utf8");
  assert.match(css, /main#main:focus \{ outline: none; \}/, "the landing container draws no outline");
});

test("each soundtrack player names its track", () => {
  // The page carries two players: a 2:58 song that loops and a
  // 5 second kernel render. Both buttons read "Play", so by name
  // alone the two were one control heard twice. The seek sliders
  // already tell them apart ("Position in the song", "Position in
  // the kernel render"). Each button name now starts with the
  // visible word and carries its track, the script swaps the
  // leading word on play and pause, and each audio element is
  // labelled for the native controls a reader gets without script.
  const html = fs.readFileSync(path.join(siteDir, "causal-harmonic", "soundtrack.html"), "utf8");
  const buttons = [...html.matchAll(/<button[^>]*data-play[^>]*aria-label="([^"]*)"[^>]*>([^<]*)<\/button>/g)];
  assert.equal(buttons.length, 2, "both play buttons carry a name");
  assert.deepEqual(buttons.map((m) => m[1]), ["Play The Paracausal Loom", "Play the kernel render"]);
  for (const m of buttons) assert.ok(m[1].startsWith(m[2]), `name "${m[1]}" starts with shown text "${m[2]}"`);
  const audios = [...html.matchAll(/<audio[^>]*aria-label="([^"]*)"/g)].map((m) => m[1]);
  assert.deepEqual(audios, ["The Paracausal Loom, recorded audio", "Kernel render, recorded audio"]);
  const js = fs.readFileSync(path.join(siteDir, "assets", "harmonic.js"), "utf8");
  assert.match(js, /const track = \(btn\.getAttribute\("aria-label"\) \|\| ""\)\.replace\(\/\^Play \/, ""\);/, "the track comes from the markup name");
  assert.match(js, /nameBtn\("Pause"\); \}\);/, "playing renames the button");
  assert.match(js, /nameBtn\("Play"\); drive\(null\); paintTime\(\); \};/, "pausing renames it back");
});
