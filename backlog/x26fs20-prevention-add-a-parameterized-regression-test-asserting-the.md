---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:src/_data/__tests__/block-setting-words.test.ts"]
dateOpened: "2027-01-02"
tags: []
---

# Prevention — Add a parameterized regression test asserting the expected structured types for the changed setti… (from web-everything/web-everything#8379 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this PR's latest advisory review named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:src/_data/__tests__/block-setting-words.test.ts:24` — Add a parameterized regression test asserting the expected structured types for the changed settings, including aggregation and order.
2. `we:src/_data/__tests__/block-setting-words.test.ts:26` — Add a table-driven test asserting the six changed settings' exact defaults, including the numeric defaults.
3. `we:src/_data/__tests__/block-setting-words.test.ts:24` — Run the check over the base data and require that it flags each word-list setting being repaired. Then widen the pattern to unquoted and double-quoted lists, or add a check:standards rule that a string setting whose description names fixed words must have a word-list type or an explicit free-text mark.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#8379@9181e970cb6b758fbc82319ef83a275f60a6115e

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
