---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:src/_includes/block-descriptions/record-table.njk", "we:src/_includes/block-descriptions/record-lanes.njk", "we:src/_includes/block-descriptions/record-list.njk", "we:src/_includes/block-descriptions/record-chart.njk"]
dateOpened: "2026-12-23"
tags: []
---

# Prevention — Add the named conformance tests and a deterministic standards gate requiring each behavioral clau… (from web-everything/web-everything#7945 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this accept verdict named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:src/_includes/block-descriptions/record-table.njk:30` — Add the named conformance tests and a deterministic standards gate requiring each behavioral clause to map to an existing test case and observable assertion.
2. `we:src/_includes/block-descriptions/record-table.njk:25` — Require a machine-checked rule-to-test manifest and parameterized conformance cases for omitted, valid and invalid inputs.
3. `we:src/_includes/block-descriptions/record-lanes.njk:8` — Add table-driven tests for each bound, label and clipping branch, and require their named assertions in the standards coverage manifest.
4. `we:src/_includes/block-descriptions/record-list.njk:10` — Gate these rule changes on named DOM/accessibility assertions, including explicit malformed inputs rather than only default values.
5. `we:src/_includes/block-descriptions/record-chart.njk:13` — Add deterministic mixed-tone boundary fixtures and map each revised chart clause to its named assertion in check:standards.
6. `we:src/_includes/block-descriptions/record-table.njk:50` — Maintain a machine-readable styling contract and gate its documented properties and piece names against parameterized rendering tests.
7. `we:src/_includes/block-descriptions/record-lanes.njk:11` — Add one sentence to the laneKeys and laneLabels descriptions and to 'What a host must do': without laneLabels the keys are shown, so give laneLabels when keys are internal. For the class, add a check:standards rule that a block property whose description page says it can be shown as a fallback states that in its JSON description.
8. `we:src/_includes/block-descriptions/record-table.njk:30` — Add a deterministic standards gate requiring changed behavioral rule IDs to reference repository-qualified test files, named cases and observable assertions; explicitly map omitted/default inputs separately from explicit inputs.
9. `we:src/_includes/block-descriptions/record-table.njk:30` — Add a machine-checked conformance manifest mapping each changed behavioral clause to a repository-qualified test file, named case, and observable assertion, including separate omitted, explicit, and invalid input cases.
10. `we:src/_includes/block-descriptions/record-lanes.njk:8` — Require clause-to-test mappings for RN-1, RN-2, RN-5, and RN-6 in a checked conformance manifest, backed by a table-driven window and omitted-versus-explicit-label test matrix.
11. `we:src/_includes/block-descriptions/record-list.njk:10` — Gate changes to RL-4, RL-5, RL-7, RL-8, and host lifecycle clauses on named conformance-test mappings with explicit accessibility-tree, text, button-presence, and update assertions.
12. `we:src/_includes/block-descriptions/record-chart.njk:13` — Add checked mappings for RC-7, RC-9, the new data-piece names, and every documented custom property, backed by rendering assertions for mixed toned/untoned records and computed-style assertions.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#7945@54f0c147127050e6d71ed187a5d8ff751c73f97c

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
