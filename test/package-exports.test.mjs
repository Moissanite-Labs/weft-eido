import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import test from "node:test";

// The exports map in package.json is the public entry point for package
// consumers. The other tests import src/ by relative path, so nothing else
// fails when an exports target moves or a subpath is renamed.

const pkg = JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8"));
const entries = Object.entries(pkg.exports);

// The subpaths a consumer may import. This list is written out here, not
// read from package.json, so deleting a subpath from the exports map fails
// this test instead of shrinking what the checks below cover. Removing or
// renaming a subpath on purpose means updating this list in the same change.
const expectedSubpaths = [
  "./aesthetic-mixer",
  "./cell-layout",
  "./condense",
  "./condense.css",
  "./glyph-font",
  "./package.json",
  "./reading-weave",
  "./reading-weave.css",
  "./research-explainer",
  "./simplex-pad",
];

test("the exports map keeps every expected subpath", () => {
  assert.deepEqual(Object.keys(pkg.exports).sort(), expectedSubpaths);
});

test("every exports target is a file in the repo", () => {
  assert.ok(entries.length > 0, "package.json defines no exports");
  for (const [subpath, target] of entries) {
    assert.equal(typeof target, "string", `${subpath} target is not a plain path`);
    assert.ok(
      existsSync(new URL(`../${target.replace(/^\.\//, "")}`, import.meta.url)),
      `${subpath} points at ${target}, which does not exist`,
    );
  }
});

test("each JavaScript subpath imports by package name", async () => {
  const js = entries.filter(([, target]) => target.endsWith(".js"));
  assert.ok(js.length > 0, "package.json exports no JavaScript subpath");
  for (const [subpath] of js) {
    const mod = await import(`${pkg.name}/${subpath.replace(/^\.\//, "")}`);
    assert.ok(Object.keys(mod).length > 0, `${subpath} exports nothing`);
  }
});

test("the package.json subpath is exported for version readers", () => {
  assert.equal(pkg.exports["./package.json"], "./package.json");
});
