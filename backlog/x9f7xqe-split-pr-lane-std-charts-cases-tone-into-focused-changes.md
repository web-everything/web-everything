---
kind: story
size: 3
status: open
scope: ["we:conformance-vectors/color-key-harness-contract.md", "we:conformance-vectors/color-key.vectors.ts", "we:conformance-vectors/dialog-harness-contract.md", "we:conformance-vectors/dialog.vectors.ts", "we:conformance-vectors/input-family-harness-contract.md", "we:conformance-vectors/input-family.vectors.ts", "we:conformance-vectors/live-region-status-harness-contract.md", "we:conformance-vectors/live-region-status.vectors.ts", "we:conformance-vectors/meter.vectors.ts", "we:conformance-vectors/notification-harness-contract.md", "we:conformance-vectors/notification.vectors.ts", "we:conformance-vectors/plain-parts-harness-contract.md", "we:conformance-vectors/plain-parts.vectors.json", "we:conformance-vectors/record-chart-harness-contract.md", "we:conformance-vectors/record-chart.vectors.ts", "we:conformance-vectors/record-lanes-harness-contract.md", "we:conformance-vectors/record-lanes.vectors.ts", "we:conformance-vectors/record-list-harness-contract.md", "we:conformance-vectors/record-list.vectors.ts", "we:conformance-vectors/record-range-harness-contract.md", "we:conformance-vectors/record-range.vectors.ts", "we:conformance-vectors/record-story-harness-contract.md", "we:conformance-vectors/record-story.vectors.ts", "we:conformance-vectors/record-strip-harness-contract.md", "we:conformance-vectors/record-strip.vectors.ts", "we:conformance-vectors/record-table-harness-contract.md", "we:conformance-vectors/record-table.vectors.ts", "we:conformance-vectors/record-treemap-harness-contract.md", "we:conformance-vectors/record-treemap.vectors.ts", "we:conformance-vectors/view-switcher-harness-contract.md", "we:conformance-vectors/view-switcher.vectors.ts", "we:custom-elements.json", "we:src/_data/blocks/record-chart.json", "we:src/_data/blocks/record-strip.json", "we:src/_includes/block-descriptions/color-key.njk", "we:src/_includes/block-descriptions/record-chart.njk", "we:src/_includes/block-descriptions/record-lanes.njk", "we:src/_includes/block-descriptions/record-list.njk", "we:src/_includes/block-descriptions/record-range.njk", "we:src/_includes/block-descriptions/record-strip.njk", "we:src/_includes/block-descriptions/record-table.njk"]
dateOpened: "2026-12-31"
tags: []
---

# Split PR lane/std-charts-cases-tone into focused changes

size-split-key:710d2cfb0f84f55826c7f771e50b61c590c1ce241ef8b55f9a2da4e7e674707c. Plan follow-up splits for PR lane/std-charts-cases-tone. File groups: we:conformance-vectors/color-key-harness-contract.md: 31; we:conformance-vectors/color-key.vectors.ts: 27; we:conformance-vectors/dialog-harness-contract.md: 36; we:conformance-vectors/dialog.vectors.ts: 19; we:conformance-vectors/input-family-harness-contract.md: 29; we:conformance-vectors/input-family.vectors.ts: 28; we:conformance-vectors/live-region-status-harness-contract.md: 44; we:conformance-vectors/live-region-status.vectors.ts: 29; we:conformance-vectors/meter.vectors.ts: 2; we:conformance-vectors/notification-harness-contract.md: 4; we:conformance-vectors/notification.vectors.ts: 4; we:conformance-vectors/plain-parts-harness-contract.md: 16; we:conformance-vectors/plain-parts.vectors.json: 4; we:conformance-vectors/record-chart-harness-contract.md: 473; we:conformance-vectors/record-chart.vectors.ts: 201; we:conformance-vectors/record-lanes-harness-contract.md: 11; we:conformance-vectors/record-lanes.vectors.ts: 8; we:conformance-vectors/record-list-harness-contract.md: 34; we:conformance-vectors/record-list.vectors.ts: 37; we:conformance-vectors/record-range-harness-contract.md: 12; we:conformance-vectors/record-range.vectors.ts: 11; we:conformance-vectors/record-story-harness-contract.md: 12; we:conformance-vectors/record-story.vectors.ts: 11; we:conformance-vectors/record-strip-harness-contract.md: 367; we:conformance-vectors/record-strip.vectors.ts: 73; we:conformance-vectors/record-table-harness-contract.md: 37; we:conformance-vectors/record-table.vectors.ts: 37; we:conformance-vectors/record-treemap-harness-contract.md: 28; we:conformance-vectors/record-treemap.vectors.ts: 8; we:conformance-vectors/view-switcher-harness-contract.md: 41; we:conformance-vectors/view-switcher.vectors.ts: 20; we:custom-elements.json: 16; we:src/&#95;data: 6; we:src/&#95;includes: 41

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
