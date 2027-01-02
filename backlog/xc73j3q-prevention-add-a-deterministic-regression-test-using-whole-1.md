---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:src/plateau/data/strips.test.ts", "we:src/plateau/types/rules/views.ts", "we:src/plateau/types/explorer/budget-page.test.ts", "we:src/plateau/types/rules/__tests__/views.test.mjs"]
dateOpened: "2027-01-02"
tags: []
---

# Prevention — Add a deterministic regression test using whole=10 and sizes 3 and 2, asserting the rendered 30% and 20%… (from plateauapp/plateau-app#468 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this accept verdict named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:src/plateau/data/strips.test.ts:120` — Add a deterministic regression test using whole=10 and sizes 3 and 2, asserting the rendered 30% and 20% proportions and unused remainder. Include it in the normal test gate; this guard remains to be filed.
2. `we:src/plateau/types/rules/views.ts:28` — Add a rules test with a rule whose known outcomes add up to less than its stops, asserting that the strip's `sizes` add up to stopped / most * 1000. For the class: a check that flags a new bar helper call with computed sizes when no test names its class.
3. `we:src/plateau/types/explorer/budget-page.test.ts:136` — Also assert that `.sx-plan` is not null before the absence check. For the class: a test lint that flags `querySelector('<parent> <child>')` with toBeNull when the parent is not asserted to exist in the same mount.

Idempotency key (do not edit): approval-prevention-key:plateauapp/plateau-app#468@e5bee87d93ca1b4a1a6ec6bfd5beec1c4c1855e6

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
