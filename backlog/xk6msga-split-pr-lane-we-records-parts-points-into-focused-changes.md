---
kind: story
size: 3
status: open
scope: ["we:conformance-vectors/detail-panel-harness-contract.md", "we:conformance-vectors/detail-panel.coverage.json", "we:conformance-vectors/detail-panel.vectors.ts", "we:conformance-vectors/dialog-harness-contract.md", "we:conformance-vectors/menu-harness-contract.md", "we:conformance-vectors/picture-pair.vectors.ts", "we:conformance-vectors/popover-harness-contract.md", "we:conformance-vectors/popover.vectors.ts", "we:conformance-vectors/record-list-harness-contract.md", "we:conformance-vectors/record-list.vectors.ts", "we:conformance-vectors/record-series-harness-contract.md", "we:conformance-vectors/record-series.vectors.ts", "we:conformance-vectors/record-story-harness-contract.md", "we:conformance-vectors/record-story.vectors.ts", "we:conformance-vectors/record-strip-harness-contract.md", "we:conformance-vectors/record-strip.vectors.ts", "we:conformance-vectors/record-table-harness-contract.md", "we:conformance-vectors/record-table.vectors.ts", "we:conformance-vectors/record-treemap-harness-contract.md", "we:conformance-vectors/record-treemap.vectors.ts", "we:conformance-vectors/record-trend-harness-contract.md", "we:conformance-vectors/record-trend.vectors.ts", "we:conformance-vectors/tooltip.vectors.ts", "we:conformance-vectors/view-switcher-harness-contract.md", "we:conformance-vectors/view-switcher.vectors.ts", "we:custom-elements.json", "we:src/_data/blocks/background-task-surface.json", "we:src/_data/blocks/master-detail.json", "we:src/_data/blocks/menu.json", "we:src/_data/blocks/record-trend.json", "we:src/_includes/block-descriptions/background-task-surface.njk", "we:src/_includes/block-descriptions/badge.njk", "we:src/_includes/block-descriptions/dialog.njk", "we:src/_includes/block-descriptions/master-detail.njk", "we:src/_includes/block-descriptions/notification.njk", "we:src/_includes/block-descriptions/popover.njk", "we:src/_includes/block-descriptions/record-series.njk", "we:src/_includes/block-descriptions/record-story.njk", "we:src/_includes/block-descriptions/record-strip.njk", "we:src/_includes/block-descriptions/record-table.njk", "we:src/_includes/block-descriptions/record-treemap.njk", "we:src/_includes/block-descriptions/record-trend.njk", "we:src/_includes/block-descriptions/view-switcher.njk", "we:tests/interaction/fixtures/change-in-place.mjs"]
dateOpened: "2026-12-29"
tags: []
---

# Split PR lane/we-records-parts-points into focused changes

size-split-key:d6b6a19462e716eb3a84f659dad01ca94689e935ec6fa7c93fe223980ac1dd99. Plan follow-up splits for PR lane/we-records-parts-points. File groups: we:conformance-vectors/detail-panel-harness-contract.md: 13; we:conformance-vectors/detail-panel.coverage.json: 12; we:conformance-vectors/detail-panel.vectors.ts: 46; we:conformance-vectors/dialog-harness-contract.md: 2; we:conformance-vectors/menu-harness-contract.md: 20; we:conformance-vectors/picture-pair.vectors.ts: 17; we:conformance-vectors/popover-harness-contract.md: 20; we:conformance-vectors/popover.vectors.ts: 12; we:conformance-vectors/record-list-harness-contract.md: 26; we:conformance-vectors/record-list.vectors.ts: 31; we:conformance-vectors/record-series-harness-contract.md: 9; we:conformance-vectors/record-series.vectors.ts: 4; we:conformance-vectors/record-story-harness-contract.md: 62; we:conformance-vectors/record-story.vectors.ts: 44; we:conformance-vectors/record-strip-harness-contract.md: 71; we:conformance-vectors/record-strip.vectors.ts: 39; we:conformance-vectors/record-table-harness-contract.md: 33; we:conformance-vectors/record-table.vectors.ts: 37; we:conformance-vectors/record-treemap-harness-contract.md: 101; we:conformance-vectors/record-treemap.vectors.ts: 43; we:conformance-vectors/record-trend-harness-contract.md: 47; we:conformance-vectors/record-trend.vectors.ts: 17; we:conformance-vectors/tooltip.vectors.ts: 2; we:conformance-vectors/view-switcher-harness-contract.md: 85; we:conformance-vectors/view-switcher.vectors.ts: 43; we:custom-elements.json: 99; we:src/&#95;data: 20; we:src/&#95;includes: 97; we:tests/interaction: 3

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
