---
kind: story
size: 3
status: open
scope: ["we:PUBLIC-CONTENT.md", "we:scripts/backlog-move/cli.mjs", "we:scripts/backlog-move/manifest.mjs", "we:scripts/backlog-move/reconcile.mjs", "we:scripts/backlog-placement-trial.mjs", "we:scripts/ci/removed-tests.json", "we:scripts/conveyor/backfill-2026-09-14-delegation-trials.mjs", "we:scripts/conveyor/flows/daemon-rebuild.flow.json", "we:scripts/conveyor/health-investigate-dispatch.mjs", "we:scripts/conveyor/main-ref-sync.mjs", "we:scripts/conveyor/repo-health.mjs", "we:scripts/conveyor/run-quality-route.mjs", "we:scripts/conveyor/run-quality-sink.mjs", "we:scripts/exec-output-baseline.json", "we:scripts/lib/worker-capacity.mjs", "we:scripts/measure-judge-spawn.mjs", "we:scripts/operations/brief-mode.mjs", "we:scripts/operations/graduate-chain-io.mjs", "we:scripts/operations/graduate-chain.mjs", "we:scripts/operations/host-capacity.mjs", "we:scripts/operations/operation-bindings.mjs", "we:scripts/operations/resource-status.mjs", "we:scripts/operations/worker-capacity.mjs", "we:scripts/push-gate-allowlist.json"]
dateOpened: "2026-12-31"
tags: []
---

# Split PR lane/we-old-code-c into focused changes

size-split-key:c39b34df08e6fc07ca9eabea247704dff4d23f0e3a76c97ebd0f89c5d1704930. Plan follow-up splits for PR lane/we-old-code-c. File groups: we:PUBLIC-CONTENT.md: 2; we:scripts/backlog-move: 246; we:scripts/backlog-placement-trial.mjs: 139; we:scripts/ci: 44; we:scripts/conveyor: 580; we:scripts/exec-output-baseline.json: 1; we:scripts/lib: 85; we:scripts/measure-judge-spawn.mjs: 300; we:scripts/operations: 378; we:scripts/push-gate-allowlist.json: 3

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
