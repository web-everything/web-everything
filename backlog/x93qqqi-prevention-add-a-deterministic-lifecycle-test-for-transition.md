---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:src/plateau/types/plan/views.ts", "we:src/plateau/types/plan/pause.test.ts", "we:src/plateau/types/plan/detail.ts", "we:src/plateau/types/plan/__tests__/views.test.mjs", "we:src/plateau/types/plan/__tests__/detail.test.mjs"]
dateOpened: "2026-12-30"
tags: []
---

# Prevention — Add a deterministic lifecycle test for transitioning from reviews/holds to no requested types, asserting… (from plateauapp/plateau-app#400 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this PR's latest advisory review named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:src/plateau/types/plan/views.ts:282` — Add a deterministic lifecycle test for transitioning from reviews/holds to no requested types, asserting that the previous follower stops exactly once.
2. `we:src/plateau/types/plan/pause.test.ts` — Extend the named test with an initial collapsed-state assertion, and assert in the phone test that the inner waiting list becomes visible only after tapping.
3. `we:src/plateau/types/plan/detail.ts:352` — Add a named test in we:src/plateau/types/plan/pause.test.ts: for a holder `shop.FIX2`, the held-group list and the step sheet both show the code. As the class guard, a check that each row of a PR's Rule/Test table names an existing test case rather than only a file.

Idempotency key (do not edit): approval-prevention-key:plateauapp/plateau-app#400@cfcf73530357516ed49473505fc2554b6d222572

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
