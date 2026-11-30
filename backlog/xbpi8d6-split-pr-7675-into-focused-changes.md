---
kind: story
size: 3
status: open
scope: ["we:docs/agent/operator-ops.md", "we:scripts/check-standards.mjs", "we:scripts/conveyor/ci-red-recovery-watch.mjs", "we:scripts/conveyor/fix-push-ci.mjs", "we:scripts/conveyor/health-investigate-dispatch.mjs", "we:scripts/conveyor/orphan-fix-round.mjs", "we:scripts/conveyor/ruling-resolved-stand-down.mjs", "we:scripts/conveyor/soak/breaks/operator-hold-computed-removal.mjs", "we:scripts/conveyor/soak/breaks/operator-hold-survives-accept.mjs", "we:scripts/lib/drain-queue-safety.mjs", "we:scripts/lib/forge-land-provider.mjs", "we:scripts/lib/gh-throttle.mjs", "we:scripts/lib/merge-gate-ci.mjs", "we:scripts/lib/merge-gate-hold-class.mjs", "we:scripts/lib/merge-gate-refresh.mjs", "we:scripts/lib/operator-hold-label-write-guard.mjs", "we:scripts/lib/operator-hold-label-write.mjs", "we:scripts/lib/protected-path-floor.mjs", "we:scripts/lib/repo-scan-tests.mjs", "we:scripts/lib/review-escalation.mjs", "we:scripts/lib/review-label-provider.mjs", "we:scripts/merge-ai-prs.mjs", "we:scripts/operations/build-priority-set-io.mjs", "we:scripts/operations/card-batch-seal-io.mjs", "we:scripts/operations/operator-controls-io.mjs", "we:scripts/operations/operator-controls.mjs", "we:scripts/operations/promote-draft-pr-dispatch.mjs", "we:scripts/operator/converge.py", "we:scripts/operator/dispatch.mjs", "we:scripts/settings/merge-gate.json", "we:skills-src/conveyor/reconcile-fix-dispatch-daemon.mjs"]
dateOpened: "2026-11-30"
tags: []
---

# Split PR #7675 into focused changes

size-split-key:c2ed38138b672f49d28e47d8867fdcecbbaf61684f4ebcb5a376a4880ff2e709. Plan follow-up splits for PR #7675. File groups: we:docs/agent: 36; we:scripts/check-standards.mjs: 5; we:scripts/conveyor: 128; we:scripts/lib: 152; we:scripts/merge-ai-prs.mjs: 13; we:scripts/operations: 139; we:scripts/operator: 5; we:scripts/settings: 2; we:skills-src/conveyor: 3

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
