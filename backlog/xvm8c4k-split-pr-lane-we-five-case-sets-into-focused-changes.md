---
kind: story
size: 3
status: open
scope: ["we:conformance-vectors/code-view-harness-contract.md", "we:conformance-vectors/code-view.vectors.ts", "we:conformance-vectors/index.ts", "we:conformance-vectors/record-heat-harness-contract.md", "we:conformance-vectors/record-heat.vectors.ts", "we:conformance-vectors/record-lanes-harness-contract.md", "we:conformance-vectors/record-lanes.vectors.ts", "we:conformance-vectors/record-table-harness-contract.md", "we:conformance-vectors/record-table.vectors.ts", "we:conformance-vectors/tabs-harness-contract.md", "we:conformance-vectors/tabs.vectors.ts", "we:custom-elements.json", "we:src/_data/blocks/code-view.json", "we:src/_data/blocks/tabs.json", "we:src/_includes/block-descriptions/code-view.njk", "we:src/_includes/block-descriptions/tabs.njk"]
dateOpened: "2026-12-26"
tags: []
---

# Split PR lane/we-five-case-sets into focused changes

size-split-key:d37063cc81ab92482d3dbe20a2ca17ed966c40b05794e0dc8c331e3d02894d07. Plan follow-up splits for PR lane/we-five-case-sets. File groups: we:conformance-vectors/code-view-harness-contract.md: 149; we:conformance-vectors/code-view.vectors.ts: 102; we:conformance-vectors/index.ts: 15; we:conformance-vectors/record-heat-harness-contract.md: 149; we:conformance-vectors/record-heat.vectors.ts: 152; we:conformance-vectors/record-lanes-harness-contract.md: 194; we:conformance-vectors/record-lanes.vectors.ts: 226; we:conformance-vectors/record-table-harness-contract.md: 220; we:conformance-vectors/record-table.vectors.ts: 269; we:conformance-vectors/tabs-harness-contract.md: 151; we:conformance-vectors/tabs.vectors.ts: 139; we:custom-elements.json: 98; we:src/&#95;data: 90; we:src/&#95;includes: 58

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
