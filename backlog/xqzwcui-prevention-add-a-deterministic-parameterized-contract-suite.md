---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:scripts/operations/__tests__/review-red-team-one-check.test.mjs", "we:scripts/lib/review-red-team-policy.mjs", "we:scripts/operations/review-extra-seats.mjs", "we:scripts/lib/red-team-gate.mjs", "we:scripts/lib/__tests__/review-red-team-policy.test.mjs", "we:scripts/operations/__tests__/review-extra-seats.test.mjs", "we:scripts/lib/__tests__/red-team-gate.test.mjs"]
dateOpened: "2027-01-02"
tags: []
---

# Prevention — Add a deterministic parameterized contract suite covering each consistency condition and the conf… (from web-everything/web-everything#8383 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this accept verdict named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:scripts/operations/__tests__/review-red-team-one-check.test.mjs:33` — Add a deterministic parameterized contract suite covering each consistency condition and the confirmed-break exception across the affected readers.
2. `we:scripts/lib/review-red-team-policy.mjs:182` — Add a parameterized normalization test for omitted, undefined, null, and explicit verdict values, asserting publication and older-row hold outcomes.
3. `we:scripts/operations/review-extra-seats.mjs:2499` — Add integration tests at the run-record persistence boundary and result-reader boundary, using a discarded pass with findings.
4. `we:scripts/operations/review-extra-seats.mjs:2487` — Add a case to we:review-job-speculative-red-team.test.mjs with a token-shaped summary, file and scenario, asserting the withheld text in both the row and the returned record. More widely: a shared test that feeds a token through every row builder that stores model text.
5. `we:scripts/lib/red-team-gate.mjs:259` — Ask isSoundRedTeamComment for empty results too (policy-clear keeps its own form), and add a table test that gives each damaged body to the merge check and the carry readers and asserts the same answer.
6. `we:scripts/lib/review-red-team-policy.mjs:178` — Either drop the exception for ruled rows with no recorded break, or add a named test beside 'an older finished row beside a newer clean one' that pins it and says why.
7. `we:scripts/lib/review-red-team-policy.mjs:135` — Add a test that renders every row accepted by finishedWholeRedTeamSeat and publishableEvidence over a grid of fields, and asserts that the comment is publishable too.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#8383@4c84e31184c75b65e1d14bfb4323e27b508b8428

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
