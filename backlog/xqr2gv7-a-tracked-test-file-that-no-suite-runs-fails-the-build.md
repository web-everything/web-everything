---
kind: story
size: 3
status: open
scope: ["we:scripts/lib/pr-merge-gate.mjs", "we:scripts/ci/__tests__/shard-assign.test.mjs"]
dateOpened: "2026-12-24"
tags: []
---

# A tracked test file that no suite runs fails the build

A pull request can rename a timed test out of every suite and write a removal line with replacedBy null in we:scripts/ci/removed-tests.json. The line passes every check in we:scripts/ci/__tests__/shard-assign.test.mjs, and scanTestTampering in we:scripts/lib/pr-merge-gate.mjs reports nothing for most such renames, so the test stops running without a hold. Found by the security seat on the review of web-everything PR 7975 (probe e12).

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

## Duplicate admission

7991 is about proving Forge routing in one run; 3448 is a finished rule against leaked harness text. Neither checks that every tracked test file is run by a suite.
