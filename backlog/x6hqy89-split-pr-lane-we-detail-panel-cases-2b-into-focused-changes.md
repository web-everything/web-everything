---
kind: story
size: 3
status: open
scope: ["we:backlog/8759-detail-panel-the-conformance-cases-still-to-come.md", "we:conformance-vectors/detail-panel-harness-contract.md", "we:conformance-vectors/detail-panel.vectors.ts", "we:src/_includes/block-descriptions/master-detail.njk"]
dateOpened: "2026-12-24"
tags: []
---

# Split PR lane/we-detail-panel-cases-2b into focused changes

size-split-key:cef33bdf654fcbbae0d1ec8b432d14ac2cc88da941b4a3e46ac8d94a96227b3f. Plan follow-up splits for PR lane/we-detail-panel-cases-2b. File groups: we:backlog/8759-detail-panel-the-conformance-cases-still-to-come.md: 14; we:conformance-vectors/detail-panel-harness-contract.md: 161; we:conformance-vectors/detail-panel.vectors.ts: 141; we:src/&#95;includes: 2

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
