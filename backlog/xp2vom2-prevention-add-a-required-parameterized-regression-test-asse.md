---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:scripts/lib/review-red-team-policy.mjs", "we:scripts/lib/red-team-gate.mjs", "we:scripts/lib/drain-red-team-evidence.mjs", "we:scripts/operations/review-extra-seats.mjs", "we:scripts/lib/__tests__/review-red-team-policy.test.mjs", "we:scripts/lib/__tests__/red-team-gate.test.mjs", "we:scripts/lib/__tests__/drain-red-team-evidence.test.mjs", "we:scripts/operations/__tests__/review-extra-seats.test.mjs"]
dateOpened: "2026-12-30"
tags: []
---

# Prevention — Add a required parameterized regression test asserting that provider failures alone never exhaust… (from web-everything/web-everything#8208 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this accept verdict named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:scripts/lib/review-red-team-policy.mjs` — Add a required parameterized regression test asserting that provider failures alone never exhaust the budget and that two unfinished answers do; this guard remains to be filed.
2. `we:scripts/lib/red-team-gate.mjs:142` — Add a case to 'only the whole comment is a "no"' in we:review-red-team-whole-form.test.mjs that puts ` · re-check error` into clean() and expects commentNo to be false. As a general guard, a mutation check in CI could remove each part of the conditions in isWholeRedTeamComment and require a red test.
3. `we:scripts/lib/drain-red-team-evidence.mjs:1222` — Add a case to we:drain-red-team-evidence.test.mjs in which a row with status ok and a wrong findingsCount gives completedRecorded false and failedSeatCount 1, plus one case for each cleared or trusted-accept guard. A check:standards rule could also forbid using completedRedTeamSeat outside we:red-team-run-result.mjs and we:scripts/lib/review-red-team-policy.mjs, except on a short allow list.
4. `we:scripts/operations/review-extra-seats.mjs:2223` — Add a test in we:review-red-team-whole-form.test.mjs in which runRecheck throws, and expect the stored finding to have couldBeSecurity true and the posted comment to say `Security: possible`.
5. `we:scripts/lib/review-red-team-policy.mjs` — Add a table-driven regression test for the budget predicate covering provider failures mixed with zero, one, and two unfinished answers, and run it in the existing test gate.
6. `we:scripts/lib/review-red-team-policy.mjs` — Add a deterministic parameterized regression test for quota, timeout, and error records preceding an unfinished pass, asserting that the remaining fresh call occurs.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#8208@39de09c186e00f929db23bd25b5bba3de3ad949a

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
