---
kind: story
size: 3
status: open
scope: ["we:.github/workflows/ci.yml", "we:docs/agent/testing/daemon-soak-io-defaults.md", "we:scripts/conveyor/soak/red-green.mjs", "we:scripts/conveyor/soak/run.mjs", "we:scripts/conveyor/soak/soak-scope.mjs", "we:scripts/lib/daemon-soak-scope.mjs", "we:scripts/lib/repo-scan-tests.mjs", "we:scripts/operations/review-job.mjs", "we:scripts/push-gate-allowlist.json"]
dateOpened: "2026-11-28"
tags: []
---

# Split PR #7636 into focused changes

size-split-key:2212e1f27a639d6fcde266afdb1a6b992a19a6dcd1f6334c9d8a6c463e02f3a4. Plan follow-up splits for PR #7636. File groups: we:.github/workflows: 19; we:docs/agent: 75; we:scripts/conveyor: 410; we:scripts/lib: 18; we:scripts/operations: 8; we:scripts/push-gate-allowlist.json: 1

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
