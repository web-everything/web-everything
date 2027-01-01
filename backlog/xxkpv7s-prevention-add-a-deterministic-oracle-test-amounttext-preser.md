---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:conformance-vectors/__tests__/record-treemap.fixture.ts", "we:conformance-vectors/record-treemap-harness-contract.md", "we:conformance-vectors/record-treemap.vectors.ts", "we:src/_includes/block-descriptions/record-treemap.njk", "we:conformance-vectors/__tests__/record-treemap.vectors.test.mjs"]
dateOpened: "2027-01-01"
tags: []
---

# Prevention — Add a deterministic oracle test, amountText-preserves-sub-1e-20-values, asserting independently t… (from web-everything/web-everything#8309 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this PR's latest advisory review named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:conformance-vectors/__tests__/record-treemap.fixture.ts:203` — Add a deterministic oracle test, amountText-preserves-sub-1e-20-values, asserting independently that full and compact representations preserve positive values below the fractional-digit limit.
2. `we:conformance-vectors/record-treemap-harness-contract.md` — Add the named mixed-record vector and a faulty sample that assigns the first colour only to unnumbered records among numbered records; require the existing conformance gate to reject it.
3. `we:conformance-vectors/record-treemap-harness-contract.md` — Add sum/of-opened-other with a grouped total different from the containing level's total, plus a faulty sample retaining the containing total, enforced by the conformance gate.
4. `we:conformance-vectors/record-treemap.vectors.ts:748` — Add a case such as short/a-hidden-amount-stays-out (withHidden() plus compact, asking boxAmounts, sumSeen, sumTold, sumInTable and sameWhateverHidden) with a faulty sample 'counts the hidden amount in short numbers only'. As a gate, add a suite test that every attribute that changes how amounts are written has at least one case with a hidden absence and sameWhateverHidden.
5. `we:conformance-vectors/record-treemap.vectors.ts:752` — Add sum/something-hidden-on-an-opened-level-keeps-it-in-sight (withHidden() at level zq-c with sum-hidden, expecting sumSeen 1 and sumSeenSays ['hidden']) and a faulty sample that hides it only on an opened level. A mutation run over the fixture's conditions would find this class.
6. `we:src/_includes/block-descriptions/record-treemap.njk:36` — Add a case that presses 'other' and asks sumSeen, and one that renders a bad series entry, sets new values and expects warnings 1. A mutation run over the fixture would flag both.
7. `we:conformance-vectors/__tests__/record-treemap.fixture.ts:1048` — Build the left-out list through tree.own(i), add those amounts to the text that `nowhere` searches, and add a case hidden/a-record-that-could-not-be-placed-keeps-its-amount-out. As a gate, a fixture test that no returned key of any case contains a hidden value.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#8309@807e3f2a5c7ee8006a76ebb4c63249719ad69969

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
