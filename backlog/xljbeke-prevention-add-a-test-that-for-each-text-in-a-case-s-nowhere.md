---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:conformance-vectors/record-chart.vectors.ts", "we:conformance-vectors/record-chart-harness-contract.md", "we:conformance-vectors/__tests__/record-chart.vectors.test.mjs"]
dateOpened: "2027-01-01"
tags: []
---

# Prevention — Add a test that, for each text in a case's nowhere, runs a model that writes exactly that text an… (from web-everything/web-everything#8351 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this PR's latest advisory review named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:conformance-vectors/record-chart.vectors.ts:14` — Add a test that, for each text in a case's `nowhere`, runs a model that writes exactly that text and expects `nowhere` to break, plus a fixed expected list for `spelled` of one count.
2. `we:conformance-vectors/record-chart-harness-contract.md:92` — Grade `saidMissing` in the `a-hidden-value-keeps-its-partial-count-back-*` cases for every form, and add a suite check that a key defined without a form limit is observed in at least one hidden-value case per form.
3. `we:conformance-vectors/record-chart.vectors.ts:18` — Add the derived shares (57%, 43%, with one decimal too) to `keptBack`, with a faulty sample that writes the percentage of a hidden count, and let the input check in the vectors test accept a share computed from the case's coverage.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#8351@9a62dd2b513aed0e06651a4c2d4e7e0189660cd6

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
