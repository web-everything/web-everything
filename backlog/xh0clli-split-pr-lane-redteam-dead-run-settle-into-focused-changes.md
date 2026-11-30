---
kind: story
size: 3
status: open
scope: ["we:docs/agent/testing/red-team-dead-run-settle.md", "we:scripts/conveyor/pr-stall-sweep.mjs", "we:scripts/conveyor/soak/breaks/red-team-dead-speculative-run-never-settled.mjs", "we:scripts/conveyor/soak/breaks/red-team-speculative-discard-undefined-head.mjs", "we:scripts/lib/red-team-dead-run-settle.mjs", "we:scripts/operations/review-job.mjs"]
dateOpened: "2026-11-30"
tags: []
---

# Split PR lane/redteam-dead-run-settle into focused changes

size-split-key:8adf1db3e70373b02a69677e1f3851a55683121c2e2addac6644e06911bbe72d. Plan follow-up splits for PR lane/redteam-dead-run-settle. File groups: we:docs/agent: 46; we:scripts/conveyor: 284; we:scripts/lib: 128; we:scripts/operations: 13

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
