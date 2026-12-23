---
kind: story
size: 3
status: open
scope: ["we:scripts/lane-pool.mjs", "we:scripts/lib/lane-borrowers.mjs", "we:scripts/lib/scheduled-lane-maintenance.mjs", "we:vitest.config.ts", "we:vitest.integration.config.ts"]
dateOpened: "2026-12-23"
tags: []
---

# Split PR lane/lane-remove-checks-borrowers-1 into focused changes

size-split-key:e175ee21e145743e296adfdbc912a159460dd546ed24d34fc0155808b263e041. Plan follow-up splits for PR lane/lane-remove-checks-borrowers-1. File groups: we:scripts/lane-pool.mjs: 264; we:scripts/lib: 200; we:vitest.config.ts: 1; we:vitest.integration.config.ts: 1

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
