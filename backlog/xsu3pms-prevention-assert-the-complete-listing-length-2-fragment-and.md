---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:scripts/__tests__/repo-scan-tests.test.mjs"]
dateOpened: "2026-12-20"
tags: []
---

# Prevention — Assert the complete 'listing length 2;' fragment and retain a nonempty missing-self case as a det… (from web-everything/web-everything#7885 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this accept verdict named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:scripts/__tests__/repo-scan-tests.test.mjs` — Assert the complete 'listing length 2;' fragment and retain a nonempty missing-self case as a deterministic regression gate.
2. `we:scripts/__tests__/repo-scan-tests.test.mjs:547` — Assert on a regex anchored to the field (e.g. toThrow(/listing length 2;/)) instead of a bare number. A cheap check:standards/lint rule could flag `toThrow(String(<number>))` or toThrow with purely numeric literals.
3. `we:scripts/__tests__/repo-scan-tests.test.mjs:23` — Don't wrap the test framework's global API to inspect source. Export the two guard bodies as named functions, or check the file's source text directly. A lint rule could forbid reassigning or shadowing `it`/`test` imported from vitest.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#7885@b8acef96ec14f0c66378079835298821c7c48e66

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
