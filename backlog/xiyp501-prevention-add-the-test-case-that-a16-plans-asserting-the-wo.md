---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:scripts/gen-wrapper/genWrapper.mjs", "we:blocks/renderers/jsx/render-strategy/crossStrategy.ts", "we:scripts/gen-wrapper/__tests__/genWrapper.test.mjs", "we:blocks/renderers/jsx/render-strategy/__tests__/crossStrategy.test.mjs"]
dateOpened: "2026-12-26"
tags: []
---

# Prevention — Add the test case that A16 plans, asserting the words "which this generator writes". For the whol… (from web-everything/web-everything#8109 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this accept verdict named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:scripts/gen-wrapper/genWrapper.mjs:344` — Add the test case that A16 plans, asserting the words "which this generator writes". For the whole class: a check that fails when a changed string in a thrown Error is not matched in full by any assertion in the test file next to it.
2. `we:blocks/renderers/jsx/render-strategy/crossStrategy.ts:609` — Add cases with a slash after an operator, a line break (also one after a backslash) and a brace with a directive on the next line. For the class: run a mutation test over the changed lines of this file in the checks, so that a guard no test notices is reported.
3. `we:blocks/renderers/jsx/render-strategy/crossStrategy.ts:495` — Write every generated attribute through one helper that refuses or escapes a double quote, with a lint rule against a template literal that puts a value straight into name="${...}" in this file. Add a test for use(rows["a"]) that expects the source unchanged with a diagnostic.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#8109@a5bde0acc11ea951e33e131508a59b26aac1aac9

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
