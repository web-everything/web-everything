---
kind: story
size: 3
status: open
scope: ["we:scripts/conveyor/soak/breaks/review-restarted-at-claude-limit.mjs", "we:scripts/lib/agent-launch-approved.json", "we:scripts/lib/claude-limit-hold.mjs", "we:scripts/lib/protected-path-floor.mjs", "we:scripts/lib/provider-quota-hold.mjs", "we:scripts/operations/cli-adapter.mjs", "we:scripts/operations/review-dispatch.mjs", "we:scripts/operations/review-job.mjs", "we:scripts/operations/review-loop-cli.mjs"]
dateOpened: "2026-12-29"
tags: []
---

# Split PR lane/we-limit-holds-review-9 into focused changes

size-split-key:cadfbf60fb6c44cc2dba59b1dc45dbe195cfb14c3dabc659964313e663984812. Plan follow-up splits for PR lane/we-limit-holds-review-9. File groups: we:scripts/conveyor: 40; we:scripts/lib: 328; we:scripts/operations: 95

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
