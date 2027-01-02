---
kind: story
size: 3
status: open
scope: ["we:conformance-vectors/behaviours-harness-contract.md", "we:conformance-vectors/behaviours.vectors.ts", "we:conformance-vectors/contexts-harness-contract.md", "we:conformance-vectors/contexts.vectors.ts", "we:conformance-vectors/record-list-harness-contract.md", "we:conformance-vectors/record-list.vectors.ts", "we:conformance-vectors/record-treemap-harness-contract.md", "we:conformance-vectors/record-treemap.vectors.ts", "we:src/_includes/block-descriptions/record-list.njk"]
dateOpened: "2027-01-01"
tags: []
---

# Split PR lane/std-points-b2-0101 into focused changes

size-split-key:7c30a1435f073e00a3cacd83ee019b3dc0e12fcaa9f6f2801fde7dd5c49fae56. Plan follow-up splits for PR lane/std-points-b2-0101. File groups: we:conformance-vectors/behaviours-harness-contract.md: 112; we:conformance-vectors/behaviours.vectors.ts: 34; we:conformance-vectors/contexts-harness-contract.md: 131; we:conformance-vectors/contexts.vectors.ts: 42; we:conformance-vectors/record-list-harness-contract.md: 261; we:conformance-vectors/record-list.vectors.ts: 62; we:conformance-vectors/record-treemap-harness-contract.md: 168; we:conformance-vectors/record-treemap.vectors.ts: 61; we:src/&#95;includes: 6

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
