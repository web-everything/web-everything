---
kind: story
size: 3
status: open
scope: ["we:scripts/conveyor/health-investigate-dispatch.mjs", "we:scripts/lib/lane-git-diet.mjs", "we:scripts/lib/protected-path-floor.mjs", "we:scripts/operations/mq-requeue-timed-out-io.mjs", "we:scripts/operations/mq-requeue-timed-out.mjs", "we:scripts/operations/operation-bindings.mjs"]
dateOpened: "2026-12-11"
tags: []
---

# Split PR lane/mq-requeue-timed-out-s2r-1 into focused changes

size-split-key:910f74b498103c87298b65b32475d877010dcfad83258111cdb8c6e67076bff5. Plan follow-up splits for PR lane/mq-requeue-timed-out-s2r-1. File groups: we:scripts/conveyor: 2; we:scripts/lib: 7; we:scripts/operations: 325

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
