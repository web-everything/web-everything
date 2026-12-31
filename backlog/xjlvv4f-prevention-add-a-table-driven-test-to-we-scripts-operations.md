---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:scripts/lib/review-red-team-policy.mjs", "we:scripts/lib/red-team-withheld-publish.mjs", "we:scripts/operations/__tests__/review-red-team-whole-form.test.mjs", "we:scripts/lib/__tests__/review-red-team-policy.test.mjs", "we:scripts/lib/__tests__/red-team-withheld-publish.test.mjs"]
dateOpened: "2026-12-31"
tags: []
---

# Prevention — Add a table-driven test to we:scripts/operations/__tests__/review-red-team-whole-form.test.mjs co… (from web-everything/web-everything#8220 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this accept verdict named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:scripts/lib/review-red-team-policy.mjs:150` — Add a table-driven test to we:scripts/operations/__tests__/review-red-team-whole-form.test.mjs covering both disagreement directions across resume and publication, asserting no comment is posted and stored evidence remains available.
2. `we:scripts/lib/review-red-team-policy.mjs:153` — Add a table-driven test that lists every stored field able to record a break (either flag, confirmedMissCount > 0, a verdict other than accept, recheckOutcome 'confirmed') and asserts for each, as an older and as the newest row, that no fresh pass starts.
3. `we:scripts/lib/review-red-team-policy.mjs:126` — Add the case 'a confirmed outcome with neither flag' to the existing it.each table 'with %s is not published, not sealed as a list and not thrown away', for both the row and the status result.
4. `we:scripts/lib/red-team-withheld-publish.mjs:94` — Add a publisher test with a row that has `confirmed: true`, no confirmedByRecheck, miss count 1 and verdict 'changes', and assert the status 'held'.
5. `we:scripts/lib/review-red-team-policy.mjs:149` — Use one shared 'flags disagree' predicate for the resume and publishableFinding, with a test table that runs both directions through resume, planner and publisher.
6. `we:scripts/operations/__tests__/review-red-team-whole-form.test.mjs` — Add a CI-run, table-driven contract test that changes one publication invariant at a time and asserts no posting and no readable seal.
7. `we:scripts/lib/review-red-team-policy.mjs` — Add a deterministic parameterized test covering both explicit flag disagreements across resume and publication, asserting no comment, no provider call, and preservation of stored evidence.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#8220@145d3ad938484931d96f883e0ef46549ee10bdf6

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
