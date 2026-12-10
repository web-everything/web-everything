---
kind: story
size: 2
status: open
scope: ["we:scripts/codex-direct-task.mjs"]
dateOpened: "2026-12-10"
tags: []
---

# Red-team follow-ups [live-reproduced, correctness-in-normal-use] from web-everything/web-everything#7809 (head 2058c34ac)

Filed mechanically by the red-team gate: the post-accept red team on web-everything/web-everything#7809 (reviewed head `2058c34ac75b7c4d81a05506ca31c415442a6bbd`) found these, Claude's re-check confirmed them, and the setting `redTeam.confirmedBreaks` files their class as a follow-up card instead of blocking the PR:

1. `we:scripts/codex-direct-task.mjs:1031` — (failing-input, degraded) False held flags still suppress the new remote route
   - Scenario: Run the standards gate with WE_HEAVY_ADMISSION_HELD='0' or 'false', an existing admission pool, and remote.enabled=true with remote.mode='always'. runGate preserves the flag, but we:heavy-admission.mjs:3540 requires a falsy environment value before entering remote routing. Both strings therefore skip the remote decision and queue locally. On an overloaded local host this can defer the gate despite available remote capacity. These values should follow the remote decision, as the newly added test claims; normalize unheld values before invoking admission or use the same exact '1' comparison downstre
   - Class: live-reproduced (basis: Exercised runGate through the real heavy-admission main entry point with in-memory platform preferences and filesystem mutations intercepted. With the flag unset, execution logged the remote decision and reached remote confinement. With '0' and 'false', neither occurred under the identical enabled/always policy. The probe stopped before filesystem writes or actual remote dispatch.)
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
