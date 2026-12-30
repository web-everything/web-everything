---
kind: story
size: 3
status: open
scope: ["we:conformance-vectors/breadcrumb-harness-contract.md", "we:conformance-vectors/breadcrumb.vectors.ts", "we:conformance-vectors/index.ts", "we:conformance-vectors/pagination-harness-contract.md", "we:conformance-vectors/pagination.vectors.ts", "we:conformance-vectors/stepper-harness-contract.md", "we:conformance-vectors/stepper.vectors.ts", "we:custom-elements.json", "we:src/_data/blocks/breadcrumb.json", "we:src/_data/blocks/pagination.json", "we:src/_data/blocks/status-indicator.json", "we:src/_data/blocks/stepper.json", "we:src/_data/intents/breadcrumb.json", "we:src/_data/semantics/breadcrumb.json", "we:src/_includes/block-descriptions/breadcrumb.njk", "we:src/_includes/block-descriptions/pagination.njk", "we:src/_includes/block-descriptions/resource-loader.njk", "we:src/_includes/block-descriptions/status-indicator.njk", "we:src/_includes/block-descriptions/stepper.njk"]
dateOpened: "2026-12-30"
tags: []
---

# Split PR lane/we-breadcrumb-pagination-stepper into focused changes

size-split-key:8626bdf6f3c601aa1af9938e42a0e504c53be32a291ec9d81b736d39906e23c9. Plan follow-up splits for PR lane/we-breadcrumb-pagination-stepper. File groups: we:conformance-vectors/breadcrumb-harness-contract.md: 714; we:conformance-vectors/breadcrumb.vectors.ts: 346; we:conformance-vectors/index.ts: 9; we:conformance-vectors/pagination-harness-contract.md: 533; we:conformance-vectors/pagination.vectors.ts: 298; we:conformance-vectors/stepper-harness-contract.md: 613; we:conformance-vectors/stepper.vectors.ts: 335; we:custom-elements.json: 354; we:src/&#95;data: 416; we:src/&#95;includes: 291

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
