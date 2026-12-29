---
kind: story
size: 3
status: open
scope: ["we:AGENTS.md", "we:conformance-vectors/index.ts", "we:conformance-vectors/record-story-harness-contract.md", "we:conformance-vectors/record-story.vectors.ts", "we:conformance-vectors/view-switcher-harness-contract.md", "we:conformance-vectors/view-switcher.vectors.ts", "we:custom-elements.json", "we:scripts/gen-plain-parts-vectors.d.mts", "we:scripts/gen-webdirectives-ssr-vectors.d.mts", "we:src/_data/blocks/record-list.json", "we:src/_data/blocks/record-story.json", "we:src/_data/blocks/view-switcher.json", "we:src/_includes/block-descriptions/audit-timeline.njk", "we:src/_includes/block-descriptions/button.njk", "we:src/_includes/block-descriptions/dialog.njk", "we:src/_includes/block-descriptions/menu.njk", "we:src/_includes/block-descriptions/record-list.njk", "we:src/_includes/block-descriptions/record-story.njk", "we:src/_includes/block-descriptions/record-table.njk", "we:src/_includes/block-descriptions/tabs.njk", "we:src/_includes/block-descriptions/view-switcher.njk"]
dateOpened: "2026-12-28"
tags: []
---

# Split PR lane/we-view-switcher-3 into focused changes

size-split-key:ab5fe0cd830cbcf8b31d353edbe68b717d35df0ddd2c04aa0e76aae49508dbba. Plan follow-up splits for PR lane/we-view-switcher-3. File groups: we:AGENTS.md: 2; we:conformance-vectors/index.ts: 6; we:conformance-vectors/record-story-harness-contract.md: 422; we:conformance-vectors/record-story.vectors.ts: 331; we:conformance-vectors/view-switcher-harness-contract.md: 957; we:conformance-vectors/view-switcher.vectors.ts: 421; we:custom-elements.json: 237; we:scripts/gen-plain-parts-vectors.d.mts: 4; we:scripts/gen-webdirectives-ssr-vectors.d.mts: 5; we:src/&#95;data: 86; we:src/&#95;includes: 74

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
