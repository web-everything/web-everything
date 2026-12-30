---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:src/_includes/block-descriptions/router.njk"]
dateOpened: "2026-12-29"
tags: []
---

# Prevention — Add the parameterized browser test to the automated suite so incorrect navigationType selection d… (from web-everything/web-everything#8177 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this accept verdict named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:src/_includes/block-descriptions/router.njk:654` — Add the parameterized browser test to the automated suite so incorrect navigationType selection deterministically fails.
2. `we:src/_includes/block-descriptions/router.njk:654` — Add a parameterized fallback test and require newly added behavioral guarantees to reference named test cases in a mechanically checked contract-to-test mapping.
3. `we:src/_includes/block-descriptions/router.njk:646` — Add a deterministic browser regression test in we:web-everything/web-everything/tests/interaction/router-example.spec.ts named 'reconnecting a failed visit at the same address reaches the restart limit'; assert that guard invocations stop at the limit despite further reinsertions.
4. `we:src/_includes/block-descriptions/router.njk:654` — Add a parameterized browser test in we:web-everything/web-everything/tests/interaction/router-example.spec.ts named 'reinsertion preserves navigationType only for a successful current-entry visit'; begin with reload or traverse and assert the guard receives that type for a valid restart and push after failure or entry replacement.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#8177@515237cb2c035ae3be314d4b7b44b9bb4bac5c9e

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
