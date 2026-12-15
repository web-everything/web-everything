---
kind: story
size: 3
status: open
scope: ["we:PUBLIC-CONTENT.md", "we:scripts/privacy-fulltree.mjs", "we:scripts/push-gate-allowlist.json"]
dateOpened: "2026-12-14"
tags: []
---

# Split PR lane/sec-public-c3-r1-reslice-1 into focused changes

size-split-key:efb4c7299b910d9149dd5157a5a8f6b7406a5a9a85c91c21a0362622d68236e5. Plan follow-up splits for PR lane/sec-public-c3-r1-reslice-1. File groups: we:PUBLIC-CONTENT.md: 77; we:scripts/privacy-fulltree.mjs: 280; we:scripts/push-gate-allowlist.json: 1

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
