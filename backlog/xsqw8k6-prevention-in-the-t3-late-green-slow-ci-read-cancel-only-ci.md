---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:scripts/operations/review-pr-io.mjs", "we:scripts/operations/__tests__/review-pr-io.test.mjs"]
dateOpened: "2026-11-30"
tags: []
---

# Prevention — In the T3 'late green / slow CI read / cancel-only CI' cases, assert readPublishHead call counts… (from web-everything/web-everything#7694 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this accept verdict named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:scripts/operations/review-pr-io.mjs:1216` — In the T3 'late green / slow CI read / cancel-only CI' cases, assert `readPublishHead` call counts (e.g. not called after the CI read that crosses the cutoff). More generally, add a changed-line mutation gate (e.g. Stryker scoped to the diff) for guard modules under scripts/operations.
2. `we:scripts/operations/review-pr-io.mjs:1837` — Add a T4 row `['unpinned accepted', { reviewedHead: null }, { index: 0 }]` that expects 'review void: missing reviewed head' after the cutoff. Class-level: a changed-line mutation gate on guard predicates.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#7694@eeb0e3d773af5cb6a904c89795591a40abfd9cbf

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
