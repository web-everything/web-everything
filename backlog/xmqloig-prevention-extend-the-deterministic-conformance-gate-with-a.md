---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:conformance-vectors/record-treemap-harness-contract.md", "we:conformance-vectors/__tests__/record-treemap.vectors.test.ts", "we:conformance-vectors/record-treemap.vectors.ts", "we:conformance-vectors/__tests__/record-treemap.vectors.test.mjs"]
dateOpened: "2027-01-01"
tags: []
---

# Prevention — Extend the deterministic conformance gate with a named non-hidden absent-unplaced case and a faul… (from web-everything/web-everything#8309 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this accept verdict named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:conformance-vectors/record-treemap-harness-contract.md:117` — Extend the deterministic conformance gate with a named non-hidden absent-unplaced case and a faulty sample that returns its raw amount.
2. `we:conformance-vectors/__tests__/record-treemap.vectors.test.ts:61` — Collect every attribute name that the cases use (or that we:custom-elements.json declares for the part) and require each to be in one of two explicit lists, 'changes how amounts are written' or 'does not'. An unlisted name fails the test, and each name in the first list needs a hidden-amount case.
3. `we:conformance-vectors/record-treemap.vectors.ts:614` — Add short/the-text-on-hover-gives-no-hidden-number and its focus twin (withHidden() with compact, then hover or focus on box 0, asking tipAmounts, nowhere and sameWhateverHidden), with a faulty sample that leaks only there. As a gate, have the hidden-amount test also run each hidden case with number="compact" added and compare the two builds.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#8309@70a9a066c8364ee3056fd968d3c66bdbab94f2e8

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
