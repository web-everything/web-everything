---
kind: story
size: 3
status: open
scope: ["we:AGENTS.md", "we:conformance-vectors/index.ts", "we:conformance-vectors/record-series-harness-contract.md", "we:conformance-vectors/record-series.vectors.ts", "we:src/_data/blocks/record-series.json", "we:src/_includes/block-descriptions/record-series.njk", "we:src/_includes/block-descriptions/record-table.njk"]
dateOpened: "2026-12-24"
tags: []
---

# Split PR lane/we-record-line-small-2 into focused changes

size-split-key:ba8f844f64f5d23fa5fbe91e76c8feb9a385d5a73b642bcdb55e5ccd5acabd6a. Plan follow-up splits for PR lane/we-record-line-small-2. File groups: we:AGENTS.md: 2; we:conformance-vectors/index.ts: 3; we:conformance-vectors/record-series-harness-contract.md: 143; we:conformance-vectors/record-series.vectors.ts: 191; we:src/&#95;data: 44; we:src/&#95;includes: 32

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
