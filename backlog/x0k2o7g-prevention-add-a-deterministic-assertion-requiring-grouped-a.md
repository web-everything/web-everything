---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:conformance-vectors/record-chart.vectors.ts", "we:conformance-vectors/__tests__/rule-rows.test.ts", "we:conformance-vectors/__tests__/record-chart.vectors.test.mjs"]
dateOpened: "2027-01-01"
tags: []
---

# Prevention — Add a deterministic assertion requiring grouped and ungrouped representations of every hidden cou… (from web-everything/web-everything#8329 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this accept verdict named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:conformance-vectors/record-chart.vectors.ts:407` — Add a deterministic assertion requiring grouped and ungrouped representations of every hidden count in the affected cases; this guard remains to be filed.
2. `we:conformance-vectors/__tests__/rule-rows.test.ts:81` — Resolve manual-check names against headings in their own contract and add a regression test asserting rejection after a referenced heading is removed; this guard remains to be filed.
3. `we:conformance-vectors/__tests__/rule-rows.test.ts:101` — Add an assertion in we:conformance-vectors/__tests__/rule-rows.test.ts that every word of OTHER_NAMES is named in at least one rule row of its own contract, so an unused exemption fails.
4. `we:conformance-vectors/record-chart.vectors.ts:407` — A test in we:record-chart.vectors.test.ts that every `nowhere` number of four or more digits stands there with and without grouping, or a faulty sample that writes the hidden count with grouping.
5. `we:conformance-vectors/__tests__/rule-rows.test.ts:86` — Read the checks by hand from the `###` headings of the row's own contract, take the two names out of OTHER_NAMES, and add a test that a removed heading is refused.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#8329@fbb15d7786a3e9f40834ca2243df8a99bc153306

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
