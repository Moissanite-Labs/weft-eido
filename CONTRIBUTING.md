# Contributing to Eido

Thanks for helping. Eido is small on purpose: a philosophy and a few modules that do one thing each.

## Rules of thumb

- **No dependencies, no build step.** Modules are plain ES modules that run in the browser and in Node 20+.
- **Every module is testable without a browser.** DOM-mounting helpers (like `mountSimplexPad`) sit beside pure
  functions, and the pure functions carry the tests.
- **One channel, one quantity.** If a change makes a visual channel encode two things, or none, explain why.
- **Accessible by default.** Controls work with pointer and keyboard, expose their value to assistive technology, and
  respect `prefers-reduced-motion`.
- **Show it on the site.** Every module in `src/` has a page in `site/components/` with an isolated demo, a snippet
  that works when pasted, and its source. `npm test` checks that the page exists and is linked from the components
  index, that relative links and imports in `site/` resolve, that pages carry a title, a main landmark, and the
  shared stylesheet, and that `site/condensed.json` matches the philosophy page. It does not check the demo, the
  snippet, or the source shown on the page. Check those yourself. If you change a passage on
  `site/philosophy.html`, update its entry in `site/condensed.json` (see
  [docs/condensing-prose.md](docs/condensing-prose.md)).
- **Say what is implemented.** `docs/philosophy.md` marks each idea as implemented here, implemented in Weft, or
  design. Keep those labels honest when you change things.

## Changes that affect ML Weft

w3ft.org and Weft's telemetry field vendor these modules. If you change an exported function's behaviour, note it in
the PR. A maintainer will update the vendored copy in
[Moissanite-Labs/weft](https://github.com/Moissanite-Labs/weft) (`python3 scripts/vendor.py --eido ../weft-eido`).

## Workflow

1. Fork, branch from `main`, and keep each PR to one concern.
2. Run `npm test`.
3. Sign off every non-merge commit with `git commit -s`
   ([Developer Certificate of Origin](https://developercertificate.org/)). The sign-off address must equal the
   commit author address. The only exemption is a Dependabot commit in a pull request Dependabot opened.
4. `main` needs one approving review, passing `test` and `dco` checks at the exact head, and linear history.
   Reviews go stale on a new push, the last push needs approval from someone other than its author, review
   threads must be resolved, and only squash and rebase merges are allowed. The copy in
   `.github/rulesets/main.json` lists a repository role bypass actor. The live ruleset read on 2026-12-22 has
   no bypass actor. Treat the live ruleset as the record and the copy as stale on that point.

Contributions are accepted under the licenses in [NOTICE](NOTICE): code under Apache-2.0 and docs under CC BY 4.0,
with the CC BY-NC 4.0 exception for four recorded media files that NOTICE names.
Report security issues as described in [SECURITY.md](SECURITY.md).
