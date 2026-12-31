---
kind: story
size: 3
status: open
scope: ["we:scripts/ci/red-team-queue-count.mjs", "we:scripts/conveyor/soak/breaks/approved-human-head-review-churn.mjs", "we:scripts/lib/drain-queue-safety.mjs", "we:scripts/lib/merge-gate-ci.mjs", "we:scripts/lib/merge-gate-hold-class.mjs", "we:scripts/lib/merge-gate-verdict.mjs", "we:scripts/lib/protected-path-floor.mjs", "we:scripts/lib/rebase-verdict-carry.mjs", "we:scripts/lib/red-team-result-counts.mjs", "we:scripts/lib/review-hold-model.mjs", "we:scripts/lib/review-red-team-on-skip.mjs", "we:scripts/lib/settings-files.mjs", "we:scripts/merge-gate-check.mjs", "we:scripts/operations/review-job.mjs"]
dateOpened: "2026-12-31"
tags: []
---

# Split PR lane/we-merge-gate-red-team-b into focused changes

size-split-key:41970908058d78f8d8c2c3cadd53c45fdafb97941087cdcea0b1504182e374e8. Plan follow-up splits for PR lane/we-merge-gate-red-team-b. File groups: we:scripts/ci: 129; we:scripts/conveyor: 15; we:scripts/lib: 320; we:scripts/merge-gate-check.mjs: 118; we:scripts/operations: 10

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
