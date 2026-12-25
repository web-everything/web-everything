---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:conformance-vectors/detail-panel-harness-contract.md"]
dateOpened: "2026-12-24"
tags: []
---

# Prevention — Add two entries to the model's test: a kind that reads ahead and reads again after the reading st… (from web-everything/web-everything#7977 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this accept verdict named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:conformance-vectors/detail-panel-harness-contract.md:57` — Add two entries to the model's test: a kind that reads ahead and reads again after the `reading` step, expected to be graded with nothing skipped, and a faulty sample that never reads, expected to fail and not to be not-run. As a general gate, require each declared not-run excuse in a harness contract to name one test where it applies and one where it must not.
2. `we:conformance-vectors/detail-panel-harness-contract.md:52` — Add a deterministic test matrix covering prior read absent, prior read without reread, and prior read followed by reread, asserting graded versus not-run outcomes.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#7977@34e611b7265be053b9322288c4f297d37eb56218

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
