---
kind: story
size: 2
status: open
scope: ["we:scripts/lib/mq-failure-evidence.mjs", "we:scripts/lib/__tests__/mq-failure-evidence.test.mjs"]
dateOpened: "2026-12-25"
tags: []
---

# Merge-queue evidence: a stack frame is not an assertion, so a test-runner RPC timeout is not a real defect

PR 8029 was held and routed to a fix agent although no test failed: merge-group run 51808838487 had 12704 passing tests and three vitest-worker 'Timeout calling onTaskUpdate' errors. we:scripts/lib/mq-failure-evidence.mjs counts any line starting with the frame marker as an assertion, so four frames from vitest and node internals were classified as a real defect. Classify a runner-only RPC timeout as non-defect. Related: card 8753.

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
