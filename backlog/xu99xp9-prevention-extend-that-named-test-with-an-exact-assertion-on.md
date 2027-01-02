---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:src/plateau/types/explorer/sums.test.ts", "we:src/plateau/types/capacity/jobs-running.test.ts"]
dateOpened: "2027-01-02"
tags: []
---

# Prevention — Extend that named test with an exact assertion on the missing-start row's note, showing only its expected… (from plateauapp/plateau-app#469 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this accept verdict named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:src/plateau/types/explorer/sums.test.ts:128` — Extend that named test with an exact assertion on the missing-start row's note, showing only its expected non-time metadata; retain it as a deterministic regression gate.
2. `we:src/plateau/types/explorer/sums.test.ts:120` — Add an assertion on the row's note, for example that the text of the row without a start holds no '–' and no clock time. For the class: a review gate that maps each bullet of the PR description to a named test and assertion.
3. `we:src/plateau/types/capacity/jobs-running.test.ts:19` — Assert the value with its unit, for example /3 jobs.*limit 14/. For the class: a mutation check on new tests that changes the fixture's value and expects a red test.

Idempotency key (do not edit): approval-prevention-key:plateauapp/plateau-app#469@907249883a69a2cdbe37083c2f87d2657c91ed35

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
