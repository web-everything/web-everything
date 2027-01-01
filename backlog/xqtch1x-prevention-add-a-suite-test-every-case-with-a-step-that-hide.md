---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:conformance-vectors/record-list.vectors.ts", "we:conformance-vectors/record-list-harness-contract.md", "we:conformance-vectors/__tests__/record-list.vectors.test.mjs"]
dateOpened: "2027-01-01"
tags: []
---

# Prevention — Add a suite test: every case with a step that hides an entry must list nowhere (or noText, notTol… (from web-everything/web-everything#8339 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this PR's latest advisory review named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:conformance-vectors/record-list.vectors.ts:942` — Add a suite test: every case with a step that hides an entry must list `nowhere` (or `noText`, `notTold` and `said` together) for the hidden words. For a group it must also list `groupName`, with a faulty sample 'keeps the hidden heading as the name of the group'. Say in the contract that `notTold` in a `render-list` case covers the group and its own name.
2. `we:conformance-vectors/record-list-harness-contract.md:2050` — Add a suite test that each kind of part with an `absence` (row, tile, group) has at least one exported case for each form in RV-1 and one hidden at first drawing, or is named under 'Not graded'.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#8339@e6e8abb83ec377090f315b9ea0ed1c73120878b2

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
