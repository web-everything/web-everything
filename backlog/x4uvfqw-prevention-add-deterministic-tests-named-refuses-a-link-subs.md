---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:scripts/lib/trim-log.mjs", "we:scripts/lib/__tests__/trim-log.test.mjs"]
dateOpened: "2026-12-25"
tags: []
---

# Prevention — Add deterministic tests named 'refuses a link substituted before open' and 'does not block on a p… (from web-everything/web-everything#8081 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this accept verdict named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:scripts/lib/trim-log.mjs:36` — Add deterministic tests named 'refuses a link substituted before open' and 'does not block on a pipe substituted before open', then gate removal of each corresponding open flag with a mutation check that makes its test fail.
2. `we:scripts/lib/trim-log.mjs:39` — Add an lstat hook to the test file's node:fs mock and two cases that swap in a pipe (in a child with a time limit) and a link right after the first look. For the class: a mutation check on changed lines in scripts/lib that reports any removed open flag that no test catches.
3. `we:scripts/lib/trim-log.mjs:46` — When the new file's gid differs from the old one, mask out the group bits (rights & ~0o070) or try fchownSync first, and add a test that uses a second group from process.getgroups(). For the class: one shared replace-file helper that handles mode and group together, with a check:standards rule against hand-written temporary-file-and-rename code in scripts/lib.
4. `we:scripts/lib/trim-log.mjs:35` — Add the two named deterministic regression tests, using a controlled replacement between inspection and opening and a child-process timeout for the pipe case.
5. `we:scripts/lib/__tests__/trim-log.test.mjs` — Add deterministic substitution tests at the lstat-to-open boundary, with a child-process timeout for the pipe case, and verify that removing each corresponding open flag makes its named test fail.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#8081@31fcea0dcb83933117a9c932f5acddff6637fd1d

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
