---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:scripts/lib/review-red-team-policy.mjs", "we:scripts/operations/review-extra-seats.mjs", "we:scripts/lib/__tests__/review-red-team-policy.test.mjs", "we:scripts/operations/__tests__/review-extra-seats.test.mjs"]
dateOpened: "2026-12-30"
tags: []
---

# Prevention — Make the older-row and older-comment length test an it.each over every field mayBeCut reads (summ… (from web-everything/web-everything#8193 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this accept verdict named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:scripts/lib/review-red-team-policy.mjs:31` — Make the older-row and older-comment length test an `it.each` over every field `mayBeCut` reads (summary, failure_scenario/scenario, classBasis, category), so dropping one field reddens a named case.
2. `we:scripts/operations/review-extra-seats.mjs:2232` — Ask the security question inside `applyRecheck`, where both raw answers are in hand, and add test cases for a security word in the re-check basis when its class loses and when the red team gives no basis.
3. `we:scripts/operations/review-extra-seats.mjs:507` — Record a dropped count on the parsed seat and the stored row, treat a non-zero count as a possible break in `redTeamBrokePr`, and add a named test with 13 findings.
4. `we:scripts/lib/review-red-team-policy.mjs:28` — Treat an older red-team comment without a `Security:` line as unsure from a much lower length, and add a named test case with indented code in the scenario.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#8193@53bce3c085deae2d49efd1aec49e7694a6247f26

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
