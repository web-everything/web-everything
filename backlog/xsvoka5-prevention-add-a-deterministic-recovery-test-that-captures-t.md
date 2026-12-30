---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:scripts/operations/__tests__/review-red-team-whole-form.test.mjs", "we:scripts/operations/review-extra-seats.mjs", "we:scripts/lib/red-team-gate.mjs", "we:scripts/lib/accept-carry-forward.mjs", "we:scripts/operations/__tests__/review-extra-seats.test.mjs", "we:scripts/lib/__tests__/red-team-gate.test.mjs", "we:scripts/lib/__tests__/accept-carry-forward.test.mjs"]
dateOpened: "2026-12-30"
tags: []
---

# Prevention — Add a deterministic recovery test that captures the retry's appended row, invokes recovery again… (from web-everything/web-everything#8208 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this accept verdict named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:scripts/operations/__tests__/review-red-team-whole-form.test.mjs:117` — Add a deterministic recovery test that captures the retry's appended row, invokes recovery again with that row, and asserts complete persisted counts and no additional provider call.
2. `we:scripts/operations/review-extra-seats.mjs:492` — Add cross-field rules to recheckEntrySaysNo (reason must be 'relevant code refutes claim') and to the seat and stored-row checks (seatVerdict 'changes' with an empty list is no "no"). Add one row for each to the 'one change to a complete "no"' table in we:scripts/operations/__tests__/review-red-team-whole-form.test.mjs.
3. `we:scripts/operations/review-extra-seats.mjs:1380` — Use one shared "finished pass" predicate in the recovery planner, the recovery guard and priorRedTeamRow, and add a test that runs an unfinished row through redTeamMode 'resume' and 'fresh' and asserts the intended outcome.
4. `we:scripts/lib/red-team-gate.mjs:80` — Require Files read (not 'none') for each [not confirmed] finding, require the head line to agree with the marker sha, the re-check status and the findings, and add a table test that deletes each line of a fully rendered comment in turn and expects no "no".
5. `we:scripts/operations/__tests__/review-red-team-whole-form.test.mjs:106` — Run each 'stored row' count case of the table through priorRedTeamRow as well, expecting null for a non-empty list whose count differs.
6. `we:scripts/lib/accept-carry-forward.mjs:387` — Assert isKnownMachineBody is false for a comment with a repeated or reordered sub-line, for example by running the comment table through all three readers.
7. `we:scripts/operations/__tests__/review-red-team-whole-form.test.mjs:117` — Extend the named regression test with a successful stubbed provider, capture the persisted row, and invoke recovery again, asserting no additional provider call and no duplicate publication.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#8208@c4d4277165ae32c3f295d3654bc8f209234d21e0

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
