---
kind: story
size: 3
status: open
scope: ["we:conformance-vectors/breadcrumb-harness-contract.md", "we:conformance-vectors/breadcrumb.vectors.ts", "we:conformance-vectors/index.ts", "we:conformance-vectors/popover-harness-contract.md", "we:conformance-vectors/popover.vectors.ts", "we:conformance-vectors/sectioned-nav-harness-contract.md", "we:conformance-vectors/sectioned-nav.vectors.ts", "we:custom-elements.json", "we:src/_data/blocks/breadcrumb.json", "we:src/_data/blocks/sectioned-nav.json", "we:src/_includes/block-descriptions/breadcrumb.njk", "we:src/_includes/block-descriptions/sectioned-nav.njk"]
dateOpened: "2026-12-30"
tags: []
---

# Split PR lane/std-nav into focused changes

size-split-key:224cf39dbb1d4bb945cb59a4ce4d4139cc8fc2ec765c7507cfb8a813e9f40592. Plan follow-up splits for PR lane/std-nav. File groups: we:conformance-vectors/breadcrumb-harness-contract.md: 115; we:conformance-vectors/breadcrumb.vectors.ts: 31; we:conformance-vectors/index.ts: 3; we:conformance-vectors/popover-harness-contract.md: 18; we:conformance-vectors/popover.vectors.ts: 7; we:conformance-vectors/sectioned-nav-harness-contract.md: 807; we:conformance-vectors/sectioned-nav.vectors.ts: 370; we:custom-elements.json: 81; we:src/&#95;data: 31; we:src/&#95;includes: 52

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
