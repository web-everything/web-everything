---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:scripts/ci/locked-build.mjs", "we:scripts/ci/copy-build-output.mjs", "we:scripts/ci/__tests__/locked-build.test.mjs", "we:scripts/ci/__tests__/copy-build-output.test.mjs"]
dateOpened: "2026-12-30"
tags: []
---

# Prevention — Add --no-unquote where tar is GNU tar, or refuse tracked names with a backslash in trackedFiles()… (from web-everything/web-everything#8218 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this PR's latest advisory review named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:scripts/ci/locked-build.mjs:155` — Add --no-unquote where tar is GNU tar, or refuse tracked names with a backslash in trackedFiles(). Add a named test that tracks `\056git\057made-up` and asserts that made-up-git-config is never piped; it must run on Linux CI. A check:standards rule could require --no-unquote wherever a script uses `tar ... -T`.
2. `we:scripts/ci/locked-build.mjs:31` — Let the stand-in list the names in the piped archive (tar -t) and assert the exact set for the two package-file steps, with a tracked .npmrc and a source file in the fixture.
3. `we:scripts/ci/copy-build-output.mjs:26` — In the workspace() fixture, give web-everything a different we:pages.json, run the copy with that folder as the current one, and assert that a page listed only there is refused.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#8218@4a446e5f4fa680d712f6d54804d967ffbeeefcd8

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
