---
kind: story
size: 3
status: open
scope: ["we:conformance-vectors/dialog-harness-contract.md", "we:conformance-vectors/dialog.vectors.ts", "we:conformance-vectors/index.ts", "we:conformance-vectors/menu-harness-contract.md", "we:conformance-vectors/menu.vectors.ts", "we:conformance-vectors/tooltip-harness-contract.md", "we:conformance-vectors/tooltip.vectors.ts", "we:custom-elements.json", "we:src/_data/blocks/dialog.json", "we:src/_data/blocks/menu.json", "we:src/_data/blocks/tooltip.json", "we:src/_includes/block-descriptions/dialog.njk", "we:src/_includes/block-descriptions/menu.njk", "we:src/_includes/block-descriptions/tooltip.njk"]
dateOpened: "2026-12-27"
tags: []
---

# Split PR lane/we-menu-tooltip-dialog into focused changes

size-split-key:512a7ee51fbf85a8850baf5ec1ad9503b8a70fcc878603d953cda87ab240258d. Plan follow-up splits for PR lane/we-menu-tooltip-dialog. File groups: we:conformance-vectors/dialog-harness-contract.md: 385; we:conformance-vectors/dialog.vectors.ts: 214; we:conformance-vectors/index.ts: 9; we:conformance-vectors/menu-harness-contract.md: 458; we:conformance-vectors/menu.vectors.ts: 302; we:conformance-vectors/tooltip-harness-contract.md: 214; we:conformance-vectors/tooltip.vectors.ts: 151; we:custom-elements.json: 138; we:src/&#95;data: 138; we:src/&#95;includes: 78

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
