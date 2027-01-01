---
kind: story
size: 3
status: open
scope: ["we:scripts/check-standards.mjs", "we:scripts/conveyor/reviews-owed.mjs", "we:scripts/lib/change-kind.mjs", "we:scripts/lib/could-let-somebody-in.mjs", "we:scripts/lib/critical-work.mjs", "we:scripts/lib/enqueue-on-event.mjs", "we:scripts/lib/let-in-answer.mjs", "we:scripts/lib/merge-gate-ci.mjs", "we:scripts/lib/protected-path-floor.mjs", "we:scripts/lib/secret-scrub.mjs", "we:scripts/merge-ai-prs.mjs", "we:scripts/merge-gate-check.mjs", "we:scripts/operations/review-pr-constants.mjs", "we:scripts/operations/review-pr-io.mjs", "we:scripts/operations/review-pr.mjs", "we:scripts/pr-land.mjs", "we:scripts/settings/merge-gate.json"]
dateOpened: "2027-01-01"
tags: []
---

# Split PR lane/we-two-kinds-r6 into focused changes

size-split-key:a20e9a5432885c70764d338e95c91fb4c73c76c8a000aeb97954561b6d72f204. Plan follow-up splits for PR lane/we-two-kinds-r6. File groups: we:scripts/check-standards.mjs: 9; we:scripts/conveyor: 62; we:scripts/lib: 230; we:scripts/merge-ai-prs.mjs: 43; we:scripts/merge-gate-check.mjs: 5; we:scripts/operations: 39; we:scripts/pr-land.mjs: 28; we:scripts/settings: 5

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
