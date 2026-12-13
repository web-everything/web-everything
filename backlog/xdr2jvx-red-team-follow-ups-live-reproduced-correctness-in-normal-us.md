---
kind: story
size: 2
status: open
scope: ["we:scripts/conveyor/owed-fix-recovery.mjs"]
dateOpened: "2026-12-12"
tags: []
---

# Red-team follow-ups [live-reproduced, correctness-in-normal-use] from web-everything/web-everything#7834 (head fc73ec61f)

Filed mechanically by the red-team gate: the post-accept red team on web-everything/web-everything#7834 (reviewed head `fc73ec61f326c490c5e47a2fbd7110cc403b90d6`) found these, Claude's re-check confirmed them, and the setting `redTeam.confirmedBreaks` files their class as a follow-up card instead of blocking the PR:

1. `we:scripts/conveyor/owed-fix-recovery.mjs:49` — (edge-case, degraded) Unrelated repositories exhaust the row cap and starve owed fixes in WE
   - Scenario: Use a fresh, complete snapshot containing 199 healthy review-stage fui rows, one healthy review-stage pa row, and we#7336 marked fix/unhandled at its current head with stageSince exactly 30 minutes ago. Reconcile WE with that current head and liveFixer returning none. Observed: detected=0, capped=1, and we#7336 receives budget-exceeded without any liveness probe. Removing the unrelated rows produces detected=1. Foreign rows consume the deterministic cap on every invocation, indefinitely excluding the eligible WE fix. Scope rows to the current repository before applying its detection budget.
   - Class: live-reproduced (basis: Reproduced through the actual runOwedFixShadow export using an in-memory snapshot and I/O adapter. Each repository remains below the existing 200-PR discovery limit; only the combined snapshot exceeds it. The failure affects shadow detection and diagnostics.)
   - Also class: correctness-in-normal-use
   - Claude's re-check: demonstrated break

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
