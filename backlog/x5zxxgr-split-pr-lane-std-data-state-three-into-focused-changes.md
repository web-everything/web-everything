---
kind: story
size: 3
status: open
scope: ["we:conformance-vectors/data-state-harness-contract.md", "we:conformance-vectors/data-state.vectors.ts", "we:custom-elements.json", "we:src/_data/blocks/data-state.json", "we:src/_includes/block-descriptions/data-state.njk"]
dateOpened: "2026-12-31"
tags: []
---

# Split PR lane/std-data-state-three into focused changes

size-split-key:637e14d996b3b263fc6ccbd2d427d797f88a2be62ad3c8189b64cfa1171c95d2. Plan follow-up splits for PR lane/std-data-state-three. File groups: we:conformance-vectors/data-state-harness-contract.md: 358; we:conformance-vectors/data-state.vectors.ts: 140; we:custom-elements.json: 18; we:src/&#95;data: 8; we:src/&#95;includes: 11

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
