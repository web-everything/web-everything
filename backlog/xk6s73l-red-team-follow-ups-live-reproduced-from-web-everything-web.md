---
kind: story
size: 2
status: open
scope: ["we:scripts/operations/daemon-host-gate-dryrun.mjs"]
dateOpened: "2026-12-04"
tags: []
---

# Red-team follow-ups [live-reproduced] from web-everything/web-everything#7782 (head 33e4af5fc)

Filed mechanically by the red-team gate: the post-accept red team on web-everything/web-everything#7782 (reviewed head `33e4af5fceb10dc19b978d9890033adc53116fbb`) found these, Claude's re-check confirmed them, and the setting `redTeam.confirmedBreaks` files their class as a follow-up card instead of blocking the PR:

1. `we:scripts/operations/daemon-host-gate-dryrun.mjs:90` — (failing-input, degraded) Nested launchctl coalition states cause valid idle gates to be rejected
   - Scenario: A loaded idle job's native launchctl output contains a top-level 'state = not running' and nested resource/jetsam coalition sections containing 'state = active'. The parser counts all three state lines, reports launchctl-failed, sets the gate and its predictions to unknown, and exits 2. It should inspect the job's top-level state, classify it as loaded-idle, and apply the ownership matrix.
   - Class: live-reproduced (basis: Captured native launchctl print output from the loaded idle com.we.primary-ff service and supplied it as the gate's launchctl response to collectHostGateDryrun with other host IO injected in memory. Observed complete:false, launchctl-failed, unknown predictions, and finishHostGateDryrun exit 2.)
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
