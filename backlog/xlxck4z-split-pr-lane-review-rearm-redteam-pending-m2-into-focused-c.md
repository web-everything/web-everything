---
kind: story
size: 3
status: open
scope: ["we:scripts/conveyor/review-referral-hold.mjs", "we:scripts/conveyor/soak/breaks/review-human-escalated-head-no-advisory.mjs", "we:skills-src/review/SKILL.md"]
dateOpened: "2026-11-28"
tags: []
---

# Split PR lane/review-rearm-redteam-pending-m2 into focused changes

size-split-key:197bc43983714d882627d2d1ac79bf5e31ced05a6b38472a494bb6701c4bdf4d. Plan follow-up splits for PR lane/review-rearm-redteam-pending-m2. File groups: we:scripts/conveyor: 305; we:skills-src/review: 2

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
