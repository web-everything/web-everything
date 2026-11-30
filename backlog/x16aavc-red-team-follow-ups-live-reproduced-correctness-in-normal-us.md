---
kind: story
size: 2
status: open
scope: ["we:scripts/readiness/forge-slot-markers.mjs"]
dateOpened: "2026-11-30"
tags: []
---

# Red-team follow-ups [live-reproduced, correctness-in-normal-use] from web-everything/web-everything#7691 (head 6cb7c4b1f)

Filed mechanically by the red-team gate: the post-accept red team on web-everything/web-everything#7691 (reviewed head `6cb7c4b1f159b4c7661537d040f3ef94e75fdf1d`) found these, Claude's re-check confirmed them, and the setting `redTeam.confirmedBreaks` files their class as a follow-up card instead of blocking the PR:

1. `we:scripts/readiness/forge-slot-markers.mjs:405` — (edge-case, degraded) Retired-host alarms count live jobs belonging to another host
   - Scenario: Keep one unreapable Forge marker in the shared pool alongside two live Mesa markers older than stuckAgeMs. Forge's retired reaper adds the Mesa markers to held without checking their host or owner liveness, then emits stuck-slots listing those healthy jobs. heavy-admission labels that event host=forge. Known markers belonging to another host should be excluded from the retired host's alarm threshold and evidence.
   - Class: live-reproduced (basis: The production reaper, with an in-memory filesystem fixture containing a young Forge marker and two old Mesa markers whose owner was alive, emitted stuck-slots naming only the two Mesa slots.)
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
