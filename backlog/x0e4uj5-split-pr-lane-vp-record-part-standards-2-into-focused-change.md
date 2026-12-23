---
kind: story
size: 3
status: open
scope: ["we:AGENTS.md", "we:src/_data/blocks/record-chart.json", "we:src/_data/blocks/record-heat.json", "we:src/_data/blocks/record-lanes.json", "we:src/_data/blocks/record-list.json", "we:src/_data/blocks/record-table.json", "we:src/_includes/block-descriptions/data-table.njk", "we:src/_includes/block-descriptions/record-chart.njk", "we:src/_includes/block-descriptions/record-heat.njk", "we:src/_includes/block-descriptions/record-lanes.njk", "we:src/_includes/block-descriptions/record-list.njk", "we:src/_includes/block-descriptions/record-table.njk"]
dateOpened: "2026-12-23"
tags: []
---

# Split PR lane/vp-record-part-standards-2 into focused changes

size-split-key:f0874d23f2862159489c12869dee9e77a2facc7e3c5b17084c014342668eb34e. Plan follow-up splits for PR lane/vp-record-part-standards-2. File groups: we:AGENTS.md: 2; we:src/&#95;data: 283; we:src/&#95;includes: 151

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
