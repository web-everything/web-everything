---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:conformance-vectors/record-list.vectors.ts", "we:src/_includes/block-descriptions/record-table.njk", "we:conformance-vectors/record-list-harness-contract.md", "we:src/_includes/block-descriptions/record-list.njk", "we:conformance-vectors/__tests__/record-list.vectors.test.mjs"]
dateOpened: "2026-12-25"
tags: []
---

# Prevention — Add a table-driven input-form and precedence test in we:conformance-vectors/__tests__/record-list… (from web-everything/web-everything#8001 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this accept verdict named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:conformance-vectors/record-list.vectors.ts:64` — Add a table-driven input-form and precedence test in we:conformance-vectors/__tests__/record-list.vectors.test.ts, including competing fallback addresses, and require it in CI.
2. `we:src/_includes/block-descriptions/record-table.njk:42` — Add replacement and focus-observation steps with a named regression case, and gate requirement coverage on an executable case mapping.
3. `we:conformance-vectors/record-list-harness-contract.md:91` — Maintain a checked rule-to-test manifest requiring a named executable or concrete planned test for each normative guarantee, including deferred driver coverage.
4. `we:conformance-vectors/record-list.vectors.ts:81` — Add the note to the narrow case's visible-text expectations and add a corresponding faulty sample to the existing deterministic sample-coverage gate.
5. `we:conformance-vectors/record-list.vectors.ts:65` — Add cases with action-href present for absent, stateless and incomplete-resolved actionLink, with a matching faulty-sample line. As a gate: a suite check that every case for a 'wins over' input also sets the losing input.
6. `we:conformance-vectors/record-list.vectors.ts:78` — Reuse the disguised-spellings set of we:detail-panel.vectors.ts (data, vbscript, mail, mixed case, tab split) for both action inputs, from one shared list of bad addresses that every suite with a link input must run.
7. `we:conformance-vectors/record-list.vectors.ts:79` — Run each RV-6 to RV-8 address case once per address input (action-href and actionLink) through a small table in the suite, so a new input cannot skip a rule.
8. `we:conformance-vectors/record-list.vectors.ts:50` — Add a markup case for action and action-of using the existing noElement key. As a gate: a check that each string input a suite sets has at least one case whose value holds markup.
9. `we:src/_includes/block-descriptions/record-list.njk:27` — Add a deterministic clause-to-test coverage gate requiring each new behavioral guarantee to identify a named test and observable assertion; record search exclusion in that mapping.
10. `we:src/_includes/block-descriptions/record-table.njk:42` — Include this temporal guarantee in a deterministic clause-to-test coverage gate, mapped to a named replacement-and-focus test with an active-element assertion.
11. `we:conformance-vectors/record-list.vectors.ts:65` — Add a deterministic precedence matrix covering resolved, refused, false, absent, and null actionLink values with an explicit competing action-href.
12. `we:conformance-vectors/record-list.vectors.ts:68` — Add a named no-word absence assertion and require a nonfocusable-action faulty sample to fail it in the existing faulty-sample gate.
13. `we:src/_includes/block-descriptions/record-table.njk:42` — Add a replacement-and-focus conformance case and a faulty sample that restores focus to the title, enforced by the suite.
14. `we:conformance-vectors/record-list-harness-contract.md:90` — Maintain a deterministic requirement-to-test manifest for new normative guarantees and reject unmapped requirements unless a concrete named planned test is supplied for preparation review.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#8001@92f4d66f35f3dbab74cc63b318c40e9673ee7f1f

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
