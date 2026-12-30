---
kind: story
size: 3
status: open
scope: ["we:AGENTS.md", "we:custom-elements.json", "we:src/_data/blocks/copy-button.json", "we:src/_data/blocks/data-state.json", "we:src/_data/blocks/press-area.json", "we:src/_data/blocks/relative-time.json", "we:src/_data/blocks/status-line.json", "we:src/_includes/block-descriptions/copy-button.njk", "we:src/_includes/block-descriptions/data-state.njk", "we:src/_includes/block-descriptions/press-area.njk", "we:src/_includes/block-descriptions/relative-time.njk", "we:src/_includes/block-descriptions/status-line.njk"]
dateOpened: "2026-12-30"
tags: []
---

# Split PR lane/we-five-pages-ahead into focused changes

size-split-key:43370d9dd7f8bd7cabbdbb1be425ad8e5135b77c6d5f1bfbd87be92b47d9d12f. Plan follow-up splits for PR lane/we-five-pages-ahead. File groups: we:AGENTS.md: 2; we:custom-elements.json: 805; we:src/&#95;data: 239; we:src/&#95;includes: 377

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
