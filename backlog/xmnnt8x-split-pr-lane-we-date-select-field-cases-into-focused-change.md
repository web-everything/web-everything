---
kind: story
size: 3
status: open
scope: ["we:conformance-vectors/input-family-harness-contract.md", "we:conformance-vectors/input-family.vectors.ts", "we:conformance-vectors/pagination-harness-contract.md", "we:conformance-vectors/stepper-harness-contract.md", "we:conformance-vectors/stepper.vectors.ts", "we:custom-elements.json", "we:src/_data/blocks/input-family.json", "we:src/_data/blocks/stepper.json", "we:src/_data/blocks/temporal.json", "we:src/_includes/block-descriptions/date-picker.njk", "we:src/_includes/block-descriptions/date-range-picker.njk", "we:src/_includes/block-descriptions/datetime-picker.njk", "we:src/_includes/block-descriptions/dropdown.njk", "we:src/_includes/block-descriptions/input-family.njk", "we:src/_includes/block-descriptions/stepper.njk", "we:src/_includes/block-descriptions/temporal.njk", "we:src/_includes/block-descriptions/time-picker.njk"]
dateOpened: "2026-12-30"
tags: []
---

# Split PR lane/we-date-select-field-cases into focused changes

size-split-key:525f1ba67e9a53bd7364d51518eaf3026ba4162587929861d7d81ab2e49279ff. Plan follow-up splits for PR lane/we-date-select-field-cases. File groups: we:conformance-vectors/input-family-harness-contract.md: 592; we:conformance-vectors/input-family.vectors.ts: 502; we:conformance-vectors/pagination-harness-contract.md: 6; we:conformance-vectors/stepper-harness-contract.md: 181; we:conformance-vectors/stepper.vectors.ts: 62; we:custom-elements.json: 564; we:src/&#95;data: 72; we:src/&#95;includes: 84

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
