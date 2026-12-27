---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:src/_includes/block-descriptions/record-table.njk", "we:conformance-vectors/record-table.vectors.ts", "we:src/_includes/block-descriptions/record-heat.njk", "we:conformance-vectors/__tests__/record-table.vectors.test.mjs"]
dateOpened: "2026-12-27"
tags: []
---

# Prevention — Add an explicit decoration mechanism to the vectors and a deterministic coverage gate requiring a… (from web-everything/web-everything#8125 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this accept verdict named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:src/_includes/block-descriptions/record-table.njk:49` — Add an explicit decoration mechanism to the vectors and a deterministic coverage gate requiring a named case for every supported mechanism.
2. `we:conformance-vectors/record-table.vectors.ts:351` — Maintain a machine-checked component-by-guarantee matrix requiring named transition cases for every component covered by a shared lifecycle rule.
3. `we:src/_includes/block-descriptions/record-heat.njk:16` — Gate changes to normative behavioral clauses on a mapping to named tests and their observable assertions.
4. `we:src/_includes/block-descriptions/record-table.njk:53` — Represent supported embedded-link forms in a fixture matrix and gate coverage on a named exclusion case for each form.
5. `we:conformance-vectors/record-table.vectors.ts:351` — Add cases for decoration with a refused link and decoration with a hidden entry (title slot in the list, a non-first column in the table), each with a faulty sample. As a durable gate, add a suite test that takes every refused-link and hidden element case, sets decoration: true on its elements, and asserts that elementsShown/elementsIn, linkTargets and warned do not change.
6. `we:src/_includes/block-descriptions/record-table.njk:53` — Add an element kind that holds a nested link (area, drawing link, slotted link) and one for an empty-alt image, each with a case; until then list them under 'Not graded' in both contracts. As a gate, a check:standards rule could require that a change to a MUST in a block-description rule also touches that rule's case list or its 'Not graded' entry.
7. `we:src/_includes/block-descriptions/record-table.njk:49` — Add independently selectable empty-alt inputs and named cases in we:conformance-vectors/__tests__/record-list.vectors.test.ts and we:conformance-vectors/__tests__/record-table.vectors.test.ts, such as a-decoration-with-empty-alt-needs-no-words, asserting no missing indication or warning and preservation of the element; require both representations in the coverage gate.
8. `we:conformance-vectors/record-table.vectors.ts:351` — Add record-table/element/a-mark-of-decoration-taken-away to we:conformance-vectors/__tests__/record-table.vectors.test.ts through the vector suite, asserting whyNot: ['none'] and warned: true after removal; require a transition case for each supported consumer.
9. `we:src/_includes/block-descriptions/record-table.njk:49` — Add a named a-summary-is-no-decoration case to the fold conformance suite, asserting a missing-name indication and developer warning, and require the contract coverage gate to map each named consumer to its test file and case.
10. `we:src/_includes/block-descriptions/record-heat.njk:15` — Add a named unit-is-visible-but-not-part-of-the-table-name case to the heat conformance suite, asserting the exact accessible name and visible unit with caption-hidden both enabled and disabled; require new normative clauses to identify their defending cases.
11. `we:src/_includes/block-descriptions/record-table.njk:49` — Add a deterministic requirement-to-case coverage gate requiring each decoration representation, naming exception, and supported transition to reference a named case and observable assertion.
12. `we:src/_includes/block-descriptions/record-heat.njk:16` — Require changed normative rules to reference named conformance cases through a deterministic coverage gate.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#8125@bac4939191b2121eaca37ce8d7aecad0386bddc2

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
