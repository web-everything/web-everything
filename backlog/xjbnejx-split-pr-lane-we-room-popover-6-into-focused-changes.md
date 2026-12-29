---
kind: story
size: 3
status: open
scope: ["we:AGENTS.md", "we:conformance-vectors/index.ts", "we:conformance-vectors/popover-harness-contract.md", "we:conformance-vectors/popover.vectors.ts", "we:conformance-vectors/record-treemap-harness-contract.md", "we:conformance-vectors/record-treemap.vectors.ts", "we:custom-elements.json", "we:src/_data/blocks/popover.json", "we:src/_includes/block-descriptions/dialog.njk", "we:src/_includes/block-descriptions/disclosure.njk", "we:src/_includes/block-descriptions/drawer.njk", "we:src/_includes/block-descriptions/menu.njk", "we:src/_includes/block-descriptions/popover.njk", "we:src/_includes/block-descriptions/record-treemap.njk"]
dateOpened: "2026-12-28"
tags: []
---

# Split PR lane/we-room-popover-6 into focused changes

size-split-key:f883747420ea8d3042dd619e60c06c0439382a15e60ecb16c68f887708693050. Plan follow-up splits for PR lane/we-room-popover-6. File groups: we:AGENTS.md: 2; we:conformance-vectors/index.ts: 3; we:conformance-vectors/popover-harness-contract.md: 479; we:conformance-vectors/popover.vectors.ts: 329; we:conformance-vectors/record-treemap-harness-contract.md: 141; we:conformance-vectors/record-treemap.vectors.ts: 91; we:custom-elements.json: 99; we:src/&#95;data: 30; we:src/&#95;includes: 36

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
