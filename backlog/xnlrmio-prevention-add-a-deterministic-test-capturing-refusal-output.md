---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:scripts/__tests__/review-set-label-clear-human-hold.test.mjs", "we:scripts/review-set-label.mjs", "we:scripts/lib/red-team-gate.mjs", "we:scripts/__tests__/review-set-label.test.mjs", "we:scripts/lib/__tests__/red-team-gate.test.mjs"]
dateOpened: "2026-12-26"
tags: []
---

# Prevention — Add a deterministic test capturing refusal output and asserting the new comment identifier for re… (from web-everything/web-everything#8110 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this accept verdict named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:scripts/__tests__/review-set-label-clear-human-hold.test.mjs:211` — Add a deterministic test capturing refusal output and asserting the new comment identifier for result, hold, and verdict arrivals.
2. `we:scripts/review-set-label.mjs:2066` — Add a deterministic ceremony test with an identifier-free newest hold, asserting marker omission and the resulting gate disposition.
3. `we:scripts/review-set-label.mjs:2391` — Derive the restore list from REVIEW_HOLD_LABELS plus awaitingAdvisory, and add a table test that runs a refused swap for every label in that set and expects each one back.
4. `we:scripts/review-set-label.mjs:391` — Export one shared verdict-heading matcher and add a check:standards rule that refuses a new inline `review — ` heading pattern outside that module.
5. `we:scripts/__tests__/review-set-label-clear-human-hold.test.mjs:239` — Add a parameterised test over every restorable hold label, and one where the second setLabels call throws and the error must name the holds.
6. `we:scripts/review-set-label.mjs:2247` — Capture the refusal output in the ceremony harness and assert that it contains the id of the arriving comment.
7. `we:scripts/lib/red-team-gate.mjs:724` — Add a red-team-gate test with a cap that names the result, a clearance that names the cap, and an identical result reposted between them, and expect the hold to stand.
8. `we:scripts/__tests__/review-set-label-clear-human-hold.test.mjs:195` — Add a deterministic assertion to the named refusal tests that captures stdout and checks the arriving comment ID for holds, results, and verdicts.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#8110@0e9d79050e712747ab92def09262659ac340c124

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
