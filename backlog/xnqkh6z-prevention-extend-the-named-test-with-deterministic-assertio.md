---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:src/plateau/types/reviews/reviews.test.ts", "we:src/plateau/types/reviews/model.ts", "we:src/plateau/types/reviews/__tests__/model.test.mjs"]
dateOpened: "2026-12-25"
tags: []
---

# Prevention — Extend the named test with deterministic assertions that unread verdicts contribute to review totals, con… (from plateauapp/plateau-app#339 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this PR's latest advisory review named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:src/plateau/types/reviews/reviews.test.ts:189` — Extend the named test with deterministic assertions that unread verdicts contribute to review totals, contribute to neither outcome total, and preserve Most reviews counts when readable verdicts become unreadable.
2. `we:src/plateau/types/reviews/model.ts:115` — Add one inconclusive review and one closing with reason 'missing' to the fixture, plus a one-review case asserting the singular sentence. For the class, run a changed-line mutation check on src/plateau/types/**/model.ts that fails when a mutated filter predicate leaves the sibling test file green.
3. `we:src/plateau/types/reviews/reviews.test.ts:189` — Extend the named test with deterministic assertions that adding missing-verdict reviews increases review totals while leaving passed and sent-back totals unchanged, and that changing only verdict readability leaves Most reviews counts unchanged.
4. `we:src/plateau/types/reviews/reviews.test.ts:190` — Extend the named test with deterministic assertions on rendered review, pass, and sent-back counts for the mixed known/unread fixture.

Idempotency key (do not edit): approval-prevention-key:plateauapp/plateau-app#339@b04ecbe2ec090c39f038ea82a3305d95c4a09d0b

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
