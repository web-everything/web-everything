---
kind: story
size: 3
status: open
scope: ["we:.github/workflows/privacy-fulltree.yml", "we:PUBLIC-CONTENT.md", "we:scripts/lib/repo-scan-tests.mjs", "we:scripts/privacy-fulltree.mjs", "we:scripts/push-gate-allowlist.json"]
dateOpened: "2026-11-29"
tags: []
---

# Split PR lane/sec-c3-fulltree-ci into focused changes

size-split-key:867d86133cf4d77ea3febb39e9c790be8114977ed2b8bf52964abf9892bfb2ac. Plan follow-up splits for PR lane/sec-c3-fulltree-ci. File groups: we:.github/workflows: 33; we:PUBLIC-CONTENT.md: 65; we:scripts/lib: 7; we:scripts/privacy-fulltree.mjs: 244; we:scripts/push-gate-allowlist.json: 1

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
