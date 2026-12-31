---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:conformance-vectors/__tests__/record-table.fixture.ts", "we:src/_includes/block-descriptions/record-heat.njk", "we:conformance-vectors/record-list.vectors.ts", "we:conformance-vectors/__tests__/record-list.fixture.ts", "we:conformance-vectors/__tests__/record-list.vectors.test.mjs"]
dateOpened: "2026-12-31"
tags: []
---

# Prevention — Add 'read steps capture successive table states' to we:conformance-vectors/__tests__/record-table… (from web-everything/web-everything#8236 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this accept verdict named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:conformance-vectors/__tests__/record-table.fixture.ts:309` — Add 'read steps capture successive table states' to we:conformance-vectors/__tests__/record-table.vectors.test.ts, asserting distinct observations before and after an update.
2. `we:src/_includes/block-descriptions/record-heat.njk:17` — Add a reader/no-cell-takes-focus vector and a faulty sample to we:conformance-vectors/__tests__/record-heat.vectors.test.ts that assert zero cell keyboard stops while preserving the reachable region.
3. `we:conformance-vectors/record-list.vectors.ts:181` — Add `origin: 'https://other.example'` to both objects. Add a suite check that every resolved link object in a vector carries the fields RV-5 requires (href plus origin, or href plus standard and id), unless the case is explicitly listed as testing an incomplete object.
4. `we:conformance-vectors/__tests__/record-list.fixture.ts:314` — Run the either-way equivalence test for each faulty sample too, not only the right part, as a standing test in we:record-list.vectors.test.ts. Also add one graded case that sets `absence: { hidden: true }` later.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#8236@ffa9b46f31c0e54afe22c24d361d3c1d78a0fde5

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
