---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:conformance-vectors/record-chart-harness-contract.md"]
dateOpened: "2027-01-01"
tags: []
---

# Prevention — Add a deterministic driver regression exercising matching and differing numeric attributes across… (from web-everything/web-everything#8358 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this PR's latest advisory review named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:conformance-vectors/record-chart-harness-contract.md:61` — Add a deterministic driver regression exercising matching and differing numeric attributes across the original and clean builds.
2. `we:conformance-vectors/record-chart-harness-contract.md:96` — Add a deterministic numerical regression with unequal scale endpoints that fails when the endpoint ratio is removed or inverted.
3. `we:conformance-vectors/record-chart-harness-contract.md:61` — Add a right kind that holds a listed number by chance in a coordinate and in an identifier, and have the model's `nowhere` apply the null-build comparison through `onlyNumber`. The existing 'a right part built another way passes every case' and faulty-sample tests would then defend both sides. File as a backlog item.
4. `we:conformance-vectors/record-chart-harness-contract.md:96` — Add a right kind 'a scale that ends at another value after a change' to the fixture and run it through the existing right-kind and `otherHeights` tests. File as a backlog item.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#8358@6d236ea25210410185fd28376833cd0f19bf7982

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
