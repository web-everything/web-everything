---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:scripts/operations/operator-why.mjs", "we:scripts/operations/operator-why-io.mjs", "we:scripts/operations/__tests__/operator-why.test.mjs", "we:scripts/operations/__tests__/operator-why-io.test.mjs"]
dateOpened: "2026-11-30"
tags: []
---

# Prevention — File a test: for a review:human PR with a live, stale or unknown claim and humanHoldDelegated und… (from web-everything/web-everything#7729 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this accept verdict named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:scripts/operations/operator-why.mjs:48` — File a test: for a review:human PR with a live, stale or unknown claim and humanHoldDelegated undefined or false, assert literally owner 'operator' and waitingFor 'human review / park'. As a class guard, add a review lens that negative or default-state tests assert literal expected values, not only equality with another run of the new code.
2. `we:scripts/operations/operator-why-io.mjs:67` — File a test that uses labels [{ name: 'review:human' }] in the delegation reader fixture and asserts humanHoldDelegated is true. As a class guard, build gh fixtures from a shared helper that emits the real response shape.
3. `we:scripts/operations/__tests__/operator-why.test.mjs` — File a PR-body check requiring a recorded result, or an explicit 'owed', for each non-test Acceptance item.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#7729@dea18604234a183ba655e5285991e7cb701e52e1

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
