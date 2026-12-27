---
kind: story
size: 3
status: open
scope: ["we:AGENTS.md", "we:conformance-vectors/index.ts", "we:conformance-vectors/record-heat.vectors.ts", "we:conformance-vectors/record-lanes.vectors.ts", "we:conformance-vectors/record-strip-harness-contract.md", "we:conformance-vectors/record-strip.vectors.ts", "we:conformance-vectors/record-table-harness-contract.md", "we:conformance-vectors/record-table.vectors.ts", "we:conformance-vectors/record-treemap-harness-contract.md", "we:conformance-vectors/record-treemap.vectors.ts", "we:custom-elements.json", "we:src/_data/blocks/dialog.json", "we:src/_data/blocks/input-family.json", "we:src/_data/blocks/menu.json", "we:src/_data/blocks/record-strip.json", "we:src/_data/blocks/record-treemap.json", "we:src/_data/blocks/tooltip.json", "we:src/_includes/block-descriptions/record-strip.njk", "we:src/_includes/block-descriptions/record-table.njk", "we:src/_includes/block-descriptions/record-treemap.njk"]
dateOpened: "2026-12-27"
tags: []
---

# Split PR lane/we-record-strip-treemap into focused changes

size-split-key:5cb21e6930ca3773c3ca7dd3a8f304654257f0813992f2768eb78eaf0d33f86c. Plan follow-up splits for PR lane/we-record-strip-treemap. File groups: we:AGENTS.md: 2; we:conformance-vectors/index.ts: 6; we:conformance-vectors/record-heat.vectors.ts: 4; we:conformance-vectors/record-lanes.vectors.ts: 4; we:conformance-vectors/record-strip-harness-contract.md: 214; we:conformance-vectors/record-strip.vectors.ts: 179; we:conformance-vectors/record-table-harness-contract.md: 21; we:conformance-vectors/record-table.vectors.ts: 21; we:conformance-vectors/record-treemap-harness-contract.md: 378; we:conformance-vectors/record-treemap.vectors.ts: 259; we:custom-elements.json: 355; we:src/&#95;data: 102; we:src/&#95;includes: 88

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
