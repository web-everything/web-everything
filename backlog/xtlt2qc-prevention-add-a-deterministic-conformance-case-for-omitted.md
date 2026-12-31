---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:conformance-vectors/__tests__/record-chart.fixture.ts", "we:conformance-vectors/record-treemap.vectors.ts", "we:conformance-vectors/record-chart.vectors.ts", "we:conformance-vectors/dialog-harness-contract.md", "we:conformance-vectors/__tests__/record-treemap.vectors.test.mjs", "we:conformance-vectors/__tests__/record-chart.vectors.test.mjs"]
dateOpened: "2026-12-31"
tags: []
---

# Prevention — Add a deterministic conformance case for omitted keys and require a positional-identity faulty sa… (from web-everything/web-everything#8265 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this accept verdict named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:conformance-vectors/__tests__/record-chart.fixture.ts:319` — Add a deterministic conformance case for omitted keys and require a positional-identity faulty sample to fail it.
2. `we:conformance-vectors/__tests__/record-chart.fixture.ts:236` — Parameterize the link-placement tests across every RC-2 table trigger and require each to assert links in both representations.
3. `we:conformance-vectors/record-treemap.vectors.ts:344` — Parameterize accessible link-name assertions across full, partial, and absent visible text, with a faulty sample specific to partial fitting.
4. `we:conformance-vectors/record-chart.vectors.ts:171` — Add a deterministic suite test: for every record-* case where an absence entry hides a label, title or value, the hidden text and that record's link address must appear in the case's `nowhere` (or `noText`), or in an explicit exemption list. Then add `nowhere: ['Tue','zed-5521']` and 'Zed clinic' to these cases, with a faulty sample for each.
5. `we:conformance-vectors/record-chart.vectors.ts:525` — Run the tone case over the existing `every` list of forms. Add a check that each rule row in the contract either has a case for each `form` it applies to or names the omitted form under 'Not graded'.
6. `we:conformance-vectors/__tests__/record-chart.fixture.ts` — Add a deterministic parameterized identity test covering keyed and unkeyed reorders, and require the positional-fallback mutant to fail the unkeyed case.
7. `we:conformance-vectors/__tests__/record-chart.fixture.ts:380` — Combine the two searches (filter `observed.nowhere` by the tone JSON as well) rather than replacing one with the other. Alternatively, add a fixture-level test that every expected `nowhere` text of a tone case is reached by at least one faulty sample.
8. `we:conformance-vectors/dialog-harness-contract.md:22` — Give the case a structural marker in its vector (for example, a required block in its metadata) and have the shared reportVector, or a schema check, turn a missing required block into `incomplete`. Then a unit test can pin it.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#8265@9a6f3c63e7d04c5d643e5a8f3b84f0a85a2e0e2a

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
