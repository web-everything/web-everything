---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:conformance-vectors/record-chart-harness-contract.md", "we:conformance-vectors/__tests__/record-chart.vectors.test.ts", "we:conformance-vectors/record-chart.vectors.ts", "we:conformance-vectors/__tests__/record-chart.vectors.test.mjs"]
dateOpened: "2027-01-01"
tags: []
---

# Prevention — Add a deterministic table-driven test of the actual matcher covering standalone percentages, prec… (from web-everything/web-everything#8354 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this PR's latest advisory review named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:conformance-vectors/record-chart-harness-contract.md:61` — Add a deterministic table-driven test of the actual matcher covering standalone percentages, preceding digits and decimal signs, and separately rendered text nodes.
2. `we:conformance-vectors/__tests__/record-chart.vectors.test.ts:186` — Generate both rounding variants independently in the expected set and assert set equality, excluding only the separately checked hidden value.
3. `we:conformance-vectors/record-chart.vectors.ts:787` — Add `wholeKept: true` to `parts-show-nothing-given-where-hidden`. Let the gate flatten a list on unsplit forms too, and name in the test each case that it leaves out (the line with one visible point), so that an exemption is never silent.
4. `we:conformance-vectors/__tests__/record-chart.vectors.test.ts:170` — Add the `toFixed` spellings to `due` with the `thousands` helper that stands in the same file, and compare the two sets for equality, leaving out only the hidden number itself (207).
5. `we:conformance-vectors/record-chart-harness-contract.md:61` — Export a small `nowhere` matcher beside `limits` in the fixture, use it in the model, and test it with "157%" (no match), "57%" (match), and two separate texts "4" and "57%" (match). State in the contract that each written text is searched on its own.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#8354@6243963ee3a8f143d852e8c8e5073dfc73d2f4f0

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
