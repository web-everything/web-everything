---
kind: story
size: 3
status: open
scope: ["we:docs/agent/delivery-loop.md", "we:scripts/conveyor/fix-procedure.mjs", "we:scripts/conveyor/rearm-review.mjs", "we:scripts/conveyor/soak/breaks/no-code-resume-spent-rearm.mjs", "we:scripts/operations/fix-run.mjs"]
dateOpened: "2026-11-29"
tags: []
---

# Split PR #7567 into focused changes

size-split-key:589f71d0f4ecf8be66cbb760fb938a8ac75f0a1aa00d555d204d3e9ba872ae6f. Plan follow-up splits for PR #7567. File groups: we:docs/agent: 50; we:scripts/conveyor: 221; we:scripts/operations: 54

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
