---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:scripts/operations/__tests__/coroner-extract-supervision.test.mjs"]
dateOpened: "2026-12-19"
tags: []
---

# Prevention — A review check (or a lint in the prep gate) that flags assertions on a derived field whose value… (from web-everything/web-everything#7877 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this accept verdict named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:scripts/operations/__tests__/coroner-extract-supervision.test.mjs:140` — A review check (or a lint in the prep gate) that flags assertions on a derived field whose value the fixture already fixes by a default. Concretely, any test asserting `coverage: 'full'` should be paired with a truncated-tail fixture, the way T13 does it. A cheap fix: add a WE_CORONER_BUILD_EVENTS_TAIL-truncated variant to MB5 where the only line older than the lookback is a malformed row, and assert coverage stays 'partial'.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#7877@dfa9ff7296cc6baf029efa44b9e3962108a913bb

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
