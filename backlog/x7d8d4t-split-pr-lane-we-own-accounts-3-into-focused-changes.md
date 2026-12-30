---
kind: story
size: 3
status: open
scope: ["we:scripts/conveyor/advisory-label-sweep.mjs", "we:scripts/conveyor/ci-heal-owed.mjs", "we:scripts/conveyor/delegated-clear-human.mjs", "we:scripts/conveyor/draft-promotion-loop.mjs", "we:scripts/conveyor/main-ci-red-core.mjs", "we:scripts/conveyor/main-ci-red-probe.mjs", "we:scripts/conveyor/pr-comments-complete.mjs", "we:scripts/conveyor/pr-live-owner-watch-io.mjs", "we:scripts/conveyor/pr-live-owner-watch.mjs", "we:scripts/conveyor/prep-review-io.mjs", "we:scripts/conveyor/prep-review.mjs", "we:scripts/conveyor/reconcile-pass.mjs", "we:scripts/conveyor/ruling-needed-sweep.mjs", "we:scripts/conveyor/soak/breaks/no-code-owed-exhausted-override.mjs", "we:scripts/conveyor/soak/breaks/no-code-rearm-later-changes.mjs", "we:scripts/conveyor/soak/breaks/no-code-rearm-recovery.mjs", "we:scripts/conveyor/soak/breaks/nocode-answer-resumed-fixer.mjs", "we:scripts/conveyor/soak/breaks/operator-rearm-answer-deadlock.mjs", "we:scripts/conveyor/soak/breaks/operator-referral-ruling-unrecordable.mjs", "we:scripts/conveyor/soak/breaks/supersede-bot-author-shapes.mjs", "we:scripts/conveyor/stale-base-refresh.mjs", "we:scripts/conveyor/stand-down-answer.mjs", "we:scripts/conveyor/standing-ruling-mark.mjs", "we:scripts/conveyor/stuck-pr-watch.mjs", "we:scripts/conveyor/supersede-rule.mjs", "we:scripts/conveyor/supersede-watch.mjs", "we:scripts/conveyor/tick-core.mjs", "we:scripts/lib/comment-accounts.mjs", "we:scripts/lib/drain-merge-strategy.mjs", "we:scripts/lib/marker-authorship.mjs", "we:scripts/lib/pr-state-io.mjs", "we:scripts/lib/pr-state/snapshot.mjs", "we:scripts/lib/queue-branch-numbering.mjs", "we:scripts/lib/repo-scan-tests.mjs", "we:scripts/lib/review-escalation.mjs", "we:scripts/lib/review-label-provider.mjs", "we:scripts/merge-ai-prs.mjs", "we:scripts/merge-gate-check.mjs", "we:scripts/operations/extend-rounds-io.mjs", "we:scripts/operations/land-advance-io.mjs", "we:scripts/operations/operator-queue.mjs", "we:scripts/operations/pr-status-io.mjs", "we:scripts/operations/probation-heal-run.mjs", "we:scripts/operations/prototype-retire.mjs", "we:scripts/operations/record-referral-ruling-io.mjs", "we:scripts/operations/review-extra-seats.mjs", "we:scripts/pr-land.mjs", "we:scripts/readiness/conveyor-state.mjs", "we:scripts/review-detail.mjs", "we:scripts/review-set-label.mjs"]
dateOpened: "2026-12-30"
tags: []
---

# Split PR lane/we-own-accounts-3 into focused changes

size-split-key:a565b4bde6755c669436089a6a17e663f67b55f7c89fc88530386574645e4ac7. Plan follow-up splits for PR lane/we-own-accounts-3. File groups: we:scripts/conveyor: 261; we:scripts/lib: 136; we:scripts/merge-ai-prs.mjs: 9; we:scripts/merge-gate-check.mjs: 6; we:scripts/operations: 30; we:scripts/pr-land.mjs: 7; we:scripts/readiness: 4; we:scripts/review-detail.mjs: 2; we:scripts/review-set-label.mjs: 4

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
