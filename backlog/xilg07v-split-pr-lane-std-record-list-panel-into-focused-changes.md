---
kind: story
size: 3
status: open
scope: ["we:conformance-vectors/detail-panel-harness-contract.md", "we:conformance-vectors/detail-panel.coverage.json", "we:conformance-vectors/detail-panel.vectors.ts", "we:conformance-vectors/record-list-harness-contract.md", "we:conformance-vectors/record-list.vectors.ts", "we:custom-elements.json", "we:src/_data/blocks/record-list.json", "we:src/_includes/block-descriptions/master-detail.njk", "we:src/_includes/block-descriptions/record-list.njk"]
dateOpened: "2026-12-31"
tags: []
---

# Split PR lane/std-record-list-panel into focused changes

size-split-key:519eb963e04d3569a179a7670f3feee19644f69e790f68972277f5575e69e4ca. Plan follow-up splits for PR lane/std-record-list-panel. File groups: we:conformance-vectors/detail-panel-harness-contract.md: 59; we:conformance-vectors/detail-panel.coverage.json: 7; we:conformance-vectors/detail-panel.vectors.ts: 27; we:conformance-vectors/record-list-harness-contract.md: 863; we:conformance-vectors/record-list.vectors.ts: 400; we:custom-elements.json: 53; we:src/&#95;data: 10; we:src/&#95;includes: 40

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
