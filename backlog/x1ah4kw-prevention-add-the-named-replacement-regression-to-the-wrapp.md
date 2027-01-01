---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:scripts/gen-wrapper/__tests__/genWrapper.test.mjs", "we:scripts/gen-wrapper/genWrapper.mjs"]
dateOpened: "2027-01-01"
tags: []
---

# Prevention — Add the named replacement regression to the wrapper test gate and verify that removing late.clear… (from web-everything/web-everything#8304 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this PR's latest advisory review named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:scripts/gen-wrapper/__tests__/genWrapper.test.mjs:657` — Add the named replacement regression to the wrapper test gate and verify that removing $late.clear() makes it fail.
2. `we:scripts/gen-wrapper/genWrapper.mjs:780` — In we:scripts/gen-wrapper/__tests__/genWrapper.test.mjs, run the test of a person's change after the definition over the same it.each table of definition shapes (own accessor, class field, class accessor) as the test before it, and use one shared helper in the generator for 'is a plain own data property'.
3. `we:scripts/gen-wrapper/genWrapper.mjs:697` — Add one test that swaps the element after a late definition and checks the order of the way back on the new one; a mutation run over the changed lines of we:scripts/gen-wrapper/genWrapper.mjs would catch the whole class.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#8304@09d0febe136c9ef6ba7c2a4b18bd5a70f04cec20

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
