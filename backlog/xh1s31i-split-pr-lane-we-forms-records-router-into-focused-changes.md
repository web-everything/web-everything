---
kind: story
size: 3
status: open
scope: ["we:conformance-vectors/button.vectors.ts", "we:conformance-vectors/code-view-harness-contract.md", "we:conformance-vectors/detail-panel-harness-contract.md", "we:conformance-vectors/detail-panel.vectors.ts", "we:conformance-vectors/index.ts", "we:conformance-vectors/input-family-harness-contract.md", "we:conformance-vectors/input-family.vectors.ts", "we:conformance-vectors/live-region-status-harness-contract.md", "we:conformance-vectors/live-region-status.vectors.ts", "we:conformance-vectors/notification-harness-contract.md", "we:conformance-vectors/plain-parts-harness-contract.md", "we:conformance-vectors/record-lanes-harness-contract.md", "we:conformance-vectors/record-lanes.vectors.ts", "we:conformance-vectors/record-list-harness-contract.md", "we:conformance-vectors/record-list.vectors.ts", "we:conformance-vectors/record-story-harness-contract.md", "we:conformance-vectors/record-story.vectors.ts", "we:conformance-vectors/record-table-harness-contract.md", "we:conformance-vectors/record-table.vectors.ts", "we:conformance-vectors/segmented-control-harness-contract.md", "we:conformance-vectors/segmented-control.vectors.ts", "we:conformance-vectors/tabs.vectors.ts", "we:conformance-vectors/webdirectives-ssr.vectors.ts", "we:custom-elements.json", "we:scripts/gen-cem.mjs", "we:src/_data/blocks/button.json", "we:src/_data/blocks/checkbox.json", "we:src/_data/blocks/notification.json", "we:src/_data/blocks/record-trend.json", "we:src/_data/blocks/router.json", "we:src/_data/blocks/segmented-control.json", "we:src/_data/intents/live-region-status.json", "we:src/_includes/block-descriptions/button.njk", "we:src/_includes/block-descriptions/code-view.njk", "we:src/_includes/block-descriptions/dropdown.njk", "we:src/_includes/block-descriptions/input-family.njk", "we:src/_includes/block-descriptions/notification.njk", "we:src/_includes/block-descriptions/record-list.njk", "we:src/_includes/block-descriptions/record-table.njk", "we:src/_includes/block-descriptions/router.njk", "we:src/_includes/block-descriptions/segmented-control.njk"]
dateOpened: "2026-12-29"
tags: []
---

# Split PR lane/we-forms-records-router into focused changes

size-split-key:ae05dbc37fef848e1a33f98fc178c36250ee16f5434950380f6f5f6ac96d5166. Plan follow-up splits for PR lane/we-forms-records-router. File groups: we:conformance-vectors/button.vectors.ts: 31; we:conformance-vectors/code-view-harness-contract.md: 8; we:conformance-vectors/detail-panel-harness-contract.md: 13; we:conformance-vectors/detail-panel.vectors.ts: 5; we:conformance-vectors/index.ts: 2; we:conformance-vectors/input-family-harness-contract.md: 15; we:conformance-vectors/input-family.vectors.ts: 14; we:conformance-vectors/live-region-status-harness-contract.md: 43; we:conformance-vectors/live-region-status.vectors.ts: 42; we:conformance-vectors/notification-harness-contract.md: 4; we:conformance-vectors/plain-parts-harness-contract.md: 46; we:conformance-vectors/record-lanes-harness-contract.md: 11; we:conformance-vectors/record-lanes.vectors.ts: 4; we:conformance-vectors/record-list-harness-contract.md: 21; we:conformance-vectors/record-list.vectors.ts: 14; we:conformance-vectors/record-story-harness-contract.md: 1; we:conformance-vectors/record-story.vectors.ts: 2; we:conformance-vectors/record-table-harness-contract.md: 11; we:conformance-vectors/record-table.vectors.ts: 2; we:conformance-vectors/segmented-control-harness-contract.md: 4; we:conformance-vectors/segmented-control.vectors.ts: 5; we:conformance-vectors/tabs.vectors.ts: 4; we:conformance-vectors/webdirectives-ssr.vectors.ts: 44; we:custom-elements.json: 56; we:scripts/gen-cem.mjs: 4; we:src/&#95;data: 42; we:src/&#95;includes: 41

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
