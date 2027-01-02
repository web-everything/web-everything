---
kind: story
size: 3
status: open
scope: ["we:scripts/codex-direct-task.mjs", "we:scripts/conveyor/soak/breaks/pool-clone-foreign-git-dir.mjs", "we:scripts/conveyor/soak/breaks/refresh-config-before-healing.mjs", "we:scripts/gemini-direct-task.mjs", "we:scripts/lane-pool.mjs", "we:scripts/lib/lane-git-hardening.mjs", "we:scripts/lib/repo-scan-tests.mjs", "we:scripts/lib/verify-lane-gate.mjs", "we:scripts/operations/probation-build-run.mjs", "we:scripts/operations/probation-heal-run.mjs", "we:scripts/push-gate-allowlist.json", "we:scripts/readiness/scope-lease-collect.mjs", "we:scripts/verify-lane.mjs"]
dateOpened: "2027-01-02"
tags: []
---

# Split PR lane/we-lane-list-2-p2r3 into focused changes

size-split-key:de38391a86fd2de25c3ad94610e2f2cccfb2b453aad5c47ea74e2e7932949593. Plan follow-up splits for PR lane/we-lane-list-2-p2r3. File groups: we:scripts/codex-direct-task.mjs: 11; we:scripts/conveyor: 47; we:scripts/gemini-direct-task.mjs: 7; we:scripts/lane-pool.mjs: 197; we:scripts/lib: 33; we:scripts/operations: 36; we:scripts/push-gate-allowlist.json: 2; we:scripts/readiness: 20; we:scripts/verify-lane.mjs: 5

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
