---
kind: story
size: 3
status: open
scope: ["we:docs/agent/platform-decisions.md", "we:scripts/conveyor/delegated-clear-human.mjs", "we:scripts/conveyor/soak/breaks/operator-referral-ruling-unrecordable.mjs", "we:scripts/lib/clear-human-gates.mjs", "we:scripts/push-gate-allowlist.json", "we:scripts/review-set-label.mjs"]
dateOpened: "2026-11-29"
tags: []
---

# Split PR lane/clear-human-gates-fail-closed into focused changes

size-split-key:83b2dd241571a0f109e93769f79df3d66fe829a0194b4fddf3049d4c662a09be. Plan follow-up splits for PR lane/clear-human-gates-fail-closed. File groups: we:docs/agent: 33; we:scripts/conveyor: 37; we:scripts/lib: 147; we:scripts/push-gate-allowlist.json: 2; we:scripts/review-set-label.mjs: 164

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
