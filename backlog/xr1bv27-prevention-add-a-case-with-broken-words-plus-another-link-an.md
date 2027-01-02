---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:conformance-vectors/press-area.vectors.ts", "we:conformance-vectors/record-chart-harness-contract.md", "we:conformance-vectors/__tests__/press-area.vectors.test.mjs"]
dateOpened: "2027-01-01"
tags: []
---

# Prevention — Add a case with broken words plus another link and a turned-off button in the row, and one with r… (from web-everything/web-everything#8365 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this PR's latest advisory review named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:conformance-vectors/press-area.vectors.ts:382` — Add a case with broken words plus another link and a turned-off button in the row, and one with row="always" and a mouse, each with a faulty sample. As a gate for the class: a check that each link state the model treats separately (such as broken) appears in at least one case with another control in the row.
2. `we:conformance-vectors/record-chart-harness-contract.md:61` — Put the comparison in a small shared function (first build, build with null, second build with the same input) with a table test: a random end with the count is found, a random identifier that holds the digits once by chance is excused.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#8365@25706c4e29ae70d2a7cfe003b09334469e2c576d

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
