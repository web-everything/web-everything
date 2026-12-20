---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:package.json", "we:scripts/build-site-demos.mjs", "we:scripts/check-site-demo-links.mjs", "we:scripts/__tests__/build-site-demos.test.mjs", "we:scripts/__tests__/check-site-demo-links.test.mjs"]
dateOpened: "2026-12-20"
tags: []
---

# Prevention — Add test:site-demos (both scripts with --self-test) and have check:standards or CI call it. Add a standard… (from frontier-ui/frontierui#69 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this accept verdict named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:package.json:19` — Add `test:site-demos` (both scripts with `--self-test`) and have `check:standards` or CI call it. Add a standards rule that every `scripts/*.mjs` defining `selfTestCases` is referenced by an npm script.
2. `we:scripts/build-site-demos.mjs:98` — Skip references that fail `decodeURIComponent` for non-HTML files, and scan only text extensions (`.html`, `.js`, `.css`). Add a self-test with a malformed-percent string in a staged `.js` file.
3. `we:scripts/check-site-demo-links.mjs:36` — Make the test observable: have the inline script set a global or write a sentinel file, and assert it never appears. Point a linked script at a local server or file: URL and assert it is never requested. Also add a check:standards rule that any `new Window(` must set disableJavaScriptEvaluation: true and disableJavaScriptFileLoading: true.
4. `we:package.json:19` — Add a check:standards rule: every scripts/*.mjs that exports selfTestCases must be called by a registered test or check script. Alternatively, add `test:scripts` that runs each `--self-test` and chain it into the existing test/check command.
5. `we:scripts/build-site-demos.mjs:78` — Add fixtures that bypass the earlier guard by calling publish() directly. Use a valid manifest whose entry sits under a symlinked ancestor dir pointing outside _site with a hash-matching file, and assert it throws and the external file survives. Add one fixture for a symlink planted at the manifest path and one at a staged target path.
6. `we:scripts/check-site-demo-links.mjs:68` — Assert on the message: make sure an existing file sits outside the root, and require a broken entry matching /escapes site root/ for the encoded-traversal link. Also unit-test siteFile() directly with assert.throws(/escapes/).
7. `we:scripts/build-site-demos.mjs:79` — Add the named fixture to selfTestCases and require the self-test runner in the automated gate, asserting that external contents and ownership metadata remain unchanged.
8. `we:scripts/build-site-demos.mjs:75` — Add the named regression test to the automated checks, and verify that removing the ownership-ancestor symlink check makes it fail.
9. `we:scripts/build-site-demos.mjs:353` — Add a `test:scripts` npm script that runs every `scripts/*.mjs --self-test` and call it from we:ci.yml. Add a `check:standards` rule that fails when a `scripts/*.mjs` file exports `selfTestCases` but no npm script or CI step runs it with `--self-test`.
10. `we:scripts/check-site-demo-links.mjs:155` — Append `&& node we:scripts/check-site-demo-links.mjs` to `build:site`, or add a CI step that runs it after `build:site`. Have `check:standards` fail when a `scripts/check-*.mjs` file is not referenced by any npm script.
11. `we:scripts/build-site-demos.mjs:183` — Make `demos` and `publicDirectory` required parameters, or add a `buildSiteDemos` test whose stub build omits one discovered demo and asserts `/Missing built demo/`, plus one with a `public/` file referenced but missing. Longer term, add a review lens for 'a default value satisfies the check written for the explicit value'.

Idempotency key (do not edit): approval-prevention-key:frontier-ui/frontierui#69@93a9360160cb481389f4f474fc57f10cc967fc82

## Acceptance

- [A1] **Executable** — TODO: a command that fails before this item lands and passes after.

Hint: a card that loosens a refusal needs two Must lines — what happens on error (refuse), and every input kind besides source code (docs, config, data) that the loosening must still treat cautiously.

Hint: For any receive or write endpoint, specify the body-size cap, rate limit, CSRF/origin check, and protection against abuse of state-resetting triggers; mirror each in the port test plan, or explain why it does not apply.

## Non-goals

- [N1] TODO: what this item deliberately does not do — or `n/a: <why>` when nothing is excluded.

## Edge cases this change must handle

One line per class: either the handling, or `n/a: <why>`.

1. **Untrusted text** — TODO: the handling, or n/a: <why>.
2. **Truncated reads** — TODO: the handling, or n/a: <why>.
3. **Shared state files** — TODO: the handling, or n/a: <why>.
4. **Fail closed** — TODO: the handling, or n/a: <why>.
5. **Identity scoping** — TODO: the handling, or n/a: <why>.
6. **State over time** — TODO: the handling, or n/a: <why>.
7. **Who wrote it** — TODO: the handling, or n/a: <why>.
