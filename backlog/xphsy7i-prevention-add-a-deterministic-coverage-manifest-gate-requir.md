---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:src/_includes/block-descriptions/popover.njk", "we:conformance-vectors/record-treemap.vectors.ts", "we:conformance-vectors/popover.vectors.ts", "we:conformance-vectors/__tests__/record-treemap.vectors.test.mjs", "we:conformance-vectors/__tests__/popover.vectors.test.mjs"]
dateOpened: "2026-12-28"
tags: []
---

# Prevention — Add a deterministic coverage-manifest gate requiring each adopted guarantee to reference a named… (from web-everything/web-everything#8156 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this PR's latest advisory review named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:src/_includes/block-descriptions/popover.njk:15` — Add a deterministic coverage-manifest gate requiring each adopted guarantee to reference a named test, including guarantees delegated to page tests; this guard remains a future backlog item, not filed during this read-only review.
2. `we:conformance-vectors/record-treemap.vectors.ts:150` — Add two cases, hidden/the-text-on-hover-gives-no-hidden-number and the same for focus: render withHidden(), hover or focus box 0, and expect nowhere: hiddenNumbers and sameWhateverHidden: true, with a faulty sample 'gives the hidden amount in the text on hover and focus'. As a gate, add a suite test that every output key which can show host data (tip, boxSays, unassignedBeside) appears in at least one case with a hidden amount.
3. `we:conformance-vectors/popover.vectors.ts:316` — In content-and-label-change-while-it-is-open, or a new case beside it, change the label to '<i>Account</i>' and expect the literal name and heading plus noElement: ['i'], with a faulty sample 'reads a changed label as markup'. As a gate, add a suite test that every attribute covered by a noElement case at render, and also changed by a `change` or `set` step somewhere, has a noElement case for that change.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#8156@c38982efcac52269d9b9c205d176bd0e7ae78a90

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
