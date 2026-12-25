---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:conformance-vectors/live-region-status.vectors.ts", "we:src/_includes/block-descriptions/reorderable-list.njk", "we:conformance-vectors/index.ts", "we:conformance-vectors/__tests__/live-region-status.vectors.test.mjs", "we:conformance-vectors/__tests__/index.test.mjs"]
dateOpened: "2026-12-25"
tags: []
---

# Prevention — Add a timing assertion to this case and a faulty sample that removes the inter-error timing floor… (from web-everything/web-everything#8065 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this accept verdict named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:conformance-vectors/live-region-status.vectors.ts:81` — Add a timing assertion to this case and a faulty sample that removes the inter-error timing floor; require the existing faulty-sample test to reject it.
2. `we:conformance-vectors/live-region-status.vectors.ts:82` — Add the untagged-error case and a faulty sample that coalesces untagged errors, enforced by the existing faulty-sample test.
3. `we:conformance-vectors/live-region-status.vectors.ts:57` — Add the combined case and a faulty sample that appends a replacement move to the queue, enforced by the existing faulty-sample test.
4. `we:src/_includes/block-descriptions/reorderable-list.njk:41` — Add a producer behavior test covering undo before and after the original write, asserting event order, correction kind, item identity, and restored position.
5. `we:conformance-vectors/live-region-status.vectors.ts:81` — A check:standards rule for intents that have a conformance suite: each normative clause on the page carries a rule id, and the gate fails when a rule id is named by no vector and no faulty sample. Then add cases for two untagged errors, a taken-back error, and notAfter/notBefore times on two waiting errors.
6. `we:conformance-vectors/live-region-status.vectors.ts:66` — The same rule-id-to-vector gate in check:standards, plus two cases: commit written, then its empty message, expecting `said` to hold only the commit; and a waiting count taken back by its tag, expecting it is never said.
7. `we:conformance-vectors/live-region-status.vectors.ts:57` — The same rule-id-to-vector gate in check:standards, plus a case with moves tagged one and two where one is updated during the pause and is still said first.
8. `we:src/_includes/block-descriptions/reorderable-list.njk:41` — A check:standards rule that a block page's normative MUST clauses map to a vector id or to an explicit untested marker with a card number; then a reorderable-list sending suite that records the statuschange events for an undo and a cancel.
9. `we:conformance-vectors/index.ts:115` — One test in we:schema.test.ts that globs `conformance-vectors/*.vectors.ts` and fails when an exported ConformanceVectorSuite is missing from `conformanceSuites`, with a named list for the deliberate exceptions.
10. `we:conformance-vectors/live-region-status.vectors.ts` — Extend the existing faulty-sample gate with untagged-error coalescing and missing-spacing faults, each mapped to the proposed named cases and observable keys.
11. `we:conformance-vectors/live-region-status.vectors.ts` — Add a replacement-requeues-move faulty sample and require the existing sample-to-case gate to verify that move/later-position-keeps-its-place rejects it.
12. `we:src/_includes/block-descriptions/reorderable-list.njk:41` — Add deterministic source-event tests for both undo timings and require named source coverage when adding producer obligations to this contract.
13. `we:src/_includes/block-descriptions/reorderable-list.njk:41` — Add producer contract tests for undo before and after writing, and gate changes to this protocol on those tests.
14. `we:conformance-vectors/live-region-status.vectors.ts` — Add these vectors and corresponding faulty samples to the existing deterministic faulty-sample gate.
15. `we:conformance-vectors/live-region-status.vectors.ts:29` — Parameterize the pause in timing vectors and add a hard-coded-default faulty sample to the existing test gate.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#8065@794340920c4b50b74abf45c82711e1b5307a5682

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
