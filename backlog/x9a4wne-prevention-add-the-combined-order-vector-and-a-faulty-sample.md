---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:conformance-vectors/__tests__/record-treemap.fixture.ts", "we:conformance-vectors/record-strip-harness-contract.md", "we:conformance-vectors/record-strip.vectors.ts", "we:conformance-vectors/record-treemap-harness-contract.md", "we:src/_includes/block-descriptions/record-table.njk", "we:conformance-vectors/record-treemap.vectors.ts", "we:src/_includes/block-descriptions/record-strip.njk", "we:conformance-vectors/__tests__/record-strip.vectors.test.mjs", "we:conformance-vectors/__tests__/record-treemap.vectors.test.mjs"]
dateOpened: "2026-12-27"
tags: []
---

# Prevention — Add the combined-order vector and a faulty sample, enforced by the existing sample-to-case test g… (from web-everything/web-everything#8146 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this accept verdict named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:conformance-vectors/__tests__/record-treemap.fixture.ts` — Add the combined-order vector and a faulty sample, enforced by the existing sample-to-case test gate.
2. `we:conformance-vectors/record-strip-harness-contract.md` — Add the named vectors and faulty samples; require each mandatory behavioral clause to map to an asserted vector in a machine-checked coverage inventory.
3. `we:conformance-vectors/record-strip.vectors.ts` — Add a mixed-size, alternating-layout vector and a nonadjacent-grouping faulty sample to the existing deterministic conformance gate.
4. `we:conformance-vectors/record-treemap-harness-contract.md` — Add a measurable control-bounds observation and threshold cases, with an undersized-control faulty sample enforced by the conformance gate.
5. `we:src/_includes/block-descriptions/record-table.njk:42` — Parameterize the anchoring regression over insertion and removal, and add a removal-only faulty sample to the existing deterministic test gate.
6. `we:conformance-vectors/record-treemap-harness-contract.md:365` — Extend the 'every rule has a line under rules and cases' test in each record-* suite: when the block page says the Record values rules apply, require a row for every RV-1 to RV-18, with a case or a stated reason. Also add a tree map case with a `javascript:` link, a user-name link, a refused link and a foreign origin.
7. `we:conformance-vectors/record-treemap.vectors.ts:101` — Add a case with a hidden record that has coverage, expecting `covered: {}`, and a faulty sample 'writes the partial count of a hidden amount'. The RV-1 to RV-18 row check proposed for the link finding would have exposed the missing RV-4 row.
8. `we:src/_includes/block-descriptions/record-strip.njk:29` — Name RV-2 in RP-3, and add `tones` to `hidden/a-hidden-value-gives-nothing-away` with a key that compares the hidden cell's look with a second build that has no tone. A table-driven test could require one hidden-entry case for every data list that a record part accepts.
9. `we:conformance-vectors/record-strip-harness-contract.md:32` — Add a deterministic consistency test comparing forbidden strings with host-supplied attributes, requiring an explicit exclusion when they overlap.
10. `we:conformance-vectors/__tests__/record-treemap.fixture.ts` — Add a deterministic combined grouping-and-unassigned vector with exact ordering assertions and a corresponding faulty sample.
11. `we:conformance-vectors/record-strip-harness-contract.md` — Assign behavioral clauses stable identifiers and gate their mapping to named cases and observable assertions, including explicit and omitted attribute variants.
12. `we:conformance-vectors/record-treemap-harness-contract.md` — Gate mandatory behavioral clauses on named case-and-assertion mappings rather than merely checking that each rule has a table row.
13. `we:src/_includes/block-descriptions/record-table.njk:42` — Parameterize the scroll-preservation regression over insertion and removal, retaining the viewport-coordinate assertion.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#8146@ba393fd0387062b586c9a8ed111d365576b4953f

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
