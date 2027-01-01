---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:scripts/operations/review-extra-seats.mjs", "we:scripts/lib/review-red-team-policy.mjs", "we:scripts/operations/__tests__/review-extra-seats.test.mjs", "we:scripts/lib/__tests__/review-red-team-policy.test.mjs"]
dateOpened: "2026-12-31"
tags: []
---

# Prevention — A parameterized test that runs every way of posting a stored result (normal, resume, publisher) a… (from web-everything/web-everything#8264 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this PR's latest advisory review named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:scripts/operations/review-extra-seats.mjs:1990` — A parameterized test that runs every way of posting a stored result (normal, resume, publisher) against the same damaged stores and expects no post, plus a check:standards rule that a readRecords() result passed to breakOnAnotherRow or rowsRecordBreak comes from a strict read.
2. `we:scripts/lib/review-red-team-policy.mjs:161` — Add a case with foldedVerdict 'accept', confirmedMissCount 1 and an empty list to both the resume and the publisher tables, and add missCountUnshown to the mutants listed in A1 of backlog card x8264rt so that its revert-red run covers each condition of damagedBreakRecord separately.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#8264@472894e2f3535cad9c58b5f996e8919256091d15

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
