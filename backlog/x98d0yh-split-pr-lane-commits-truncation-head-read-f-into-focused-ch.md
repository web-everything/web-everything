---
kind: story
size: 3
status: open
scope: ["we:scripts/conveyor/head-commit-date.mjs", "we:scripts/conveyor/pr-comments-complete.mjs", "we:scripts/conveyor/pr-stall-sweep.mjs", "we:scripts/conveyor/soak/breaks/operator-rearm-answer-deadlock.mjs", "we:scripts/conveyor/stand-down-answer.md", "we:scripts/conveyor/stand-down-answer.mjs", "we:scripts/lib/strict-read.mjs", "we:scripts/operations/pr-sweep-io.mjs"]
dateOpened: "2026-11-28"
tags: []
---

# Split PR lane/commits-truncation-head-read-f into focused changes

size-split-key:0ee80a240c9d2129878193d47a8734c4caff6f1234db0b7b6693ac76a17b5050. Plan follow-up splits for PR lane/commits-truncation-head-read-f. File groups: we:scripts/conveyor: 337; we:scripts/lib: 103; we:scripts/operations: 71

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
