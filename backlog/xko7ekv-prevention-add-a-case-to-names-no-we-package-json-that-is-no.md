---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:scripts/lib/constellation-boundary.mjs", "we:scripts/lib/__tests__/constellation-boundary.test.mjs"]
dateOpened: "2027-01-01"
tags: []
---

# Prevention — Add a case to "names no we:package.json that is not there from what follows a ..." where the requ… (from web-everything/web-everything#8347 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this PR's latest advisory review named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:scripts/lib/constellation-boundary.mjs:595` — Add a case to "names no we:package.json that is not there from what follows a ..." where the require stands in a comment and leads through we:contracts/p/package.json to test code, and assert that the value is absent from the findings.
2. `we:scripts/lib/constellation-boundary.mjs:788` — In the same test, add a run with a base from before the we:package.json was added, delete the file in the folder only, and expect [1, 1].
3. `we:scripts/lib/constellation-boundary.mjs:496` — If plain paths should be held back too, drop the mark condition so that every name must be in fileSet or gone, and add a test for a path without a mark.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#8347@a680f32d91cc9ba4ff55441e63fb2d22b94888ef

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
