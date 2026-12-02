---
kind: story
size: 3
status: open
scope: ["we:docs/agent/platform-decisions.md", "we:docs/agent/testing.md", "we:scripts/conveyor/verify-dispatch.mjs", "we:scripts/conveyor/verify-gate-job.mjs", "we:scripts/lib/lane-verify-deferred.mjs", "we:scripts/lib/lane-verify.mjs", "we:scripts/lib/tree-watchdog.mjs", "we:scripts/lib/verify-lane-gate.mjs", "we:scripts/lib/verify-settings.mjs", "we:scripts/push-gate-allowlist.json", "we:scripts/verify-lane.mjs"]
dateOpened: "2026-12-02"
tags: []
---

# Split PR lane/verify-phase-budget-by-selection-2 into focused changes

size-split-key:59f5365a704450a233494feaf211509b68203691fdde059efd9b4f45d220b44e. Plan follow-up splits for PR lane/verify-phase-budget-by-selection-2. File groups: we:docs/agent: 20; we:scripts/conveyor: 137; we:scripts/lib: 145; we:scripts/push-gate-allowlist.json: 2; we:scripts/verify-lane.mjs: 74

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
