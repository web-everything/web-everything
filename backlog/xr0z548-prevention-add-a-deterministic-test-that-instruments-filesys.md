---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:scripts/operations/__tests__/let-in-answer.test.mjs", "we:scripts/operations/review-pr.mjs", "we:scripts/lib/let-in-answer.mjs", "we:scripts/operations/review-loop-cli.mjs", "we:scripts/operations/__tests__/review-pr.test.mjs", "we:scripts/lib/__tests__/let-in-answer.test.mjs", "we:scripts/operations/__tests__/review-loop-cli.test.mjs"]
dateOpened: "2027-01-02"
tags: []
---

# Prevention — Add a deterministic test that instruments filesystem reads and asserts the promised byte or range… (from web-everything/web-everything#8382 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this accept verdict named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:scripts/operations/__tests__/let-in-answer.test.mjs:293` — Add a deterministic test that instruments filesystem reads and asserts the promised byte or range bound whenever partial reading is claimed.
2. `we:scripts/operations/review-pr.mjs:3311` — Strip keptApart fields, and an old letIn.way, when a saved run is loaded or rewound, with a test that resumes an old-shape record and asserts the marker is absent from outcomePayload, renderOutcome and buildOutcome.
3. `we:scripts/lib/let-in-answer.mjs:5` — Add a test that drives a parallel batch with one failing seat and asserts that no output holds the marker, and either apply keptApart to saved seats or name prefilledSeats in the comment.
4. `we:scripts/operations/review-loop-cli.mjs:2156` — Move the refusal output into an exported function that takes the outbox, or add one spawned CLI test that asserts the line on stderr for a refused start.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#8382@14d4f2de62bd5c3e65b252951bb17c5ab16f294c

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
