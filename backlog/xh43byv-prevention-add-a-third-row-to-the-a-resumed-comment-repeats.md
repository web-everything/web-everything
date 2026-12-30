---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:scripts/operations/review-extra-seats.mjs", "we:scripts/operations/review-pr.mjs", "we:scripts/operations/__tests__/review-extra-seats.test.mjs", "we:scripts/operations/__tests__/review-pr.test.mjs"]
dateOpened: "2026-12-30"
tags: []
---

# Prevention — Add a third row to the a resumed comment repeats the stored security answer table: with couldBeSe… (from web-everything/web-everything#8193 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this accept verdict named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:scripts/operations/review-extra-seats.mjs:1774` — Add a third row to the `a resumed comment repeats the stored security answer` table: with couldBeSecurity undefined, the comment has no `Security:` line and hadSecurityFinding returns true. More generally, a review-lens rule that each tri-state safety flag is tested as true, false and absent at every copy site.
2. `we:scripts/operations/review-pr.mjs:3020` — Start the security answer as unknown and set it to false only when the security seat returned an array. Add a named reducer test in which the security seat returns no findings list and redTeamNoWayIn must be false.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#8193@d09d892e038437aa5d9e1dac43ea5dd8b2a43d4c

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
