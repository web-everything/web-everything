---
kind: story
size: 2
status: open
scope: ["we:scripts/lib/disk-floor.mjs"]
dateOpened: "2026-12-23"
tags: []
---

# Red-team follow-ups [live-reproduced, correctness-in-normal-use] from web-everything/web-everything#7932 (head 07b5378d6)

Filed mechanically by the red-team gate: the post-accept red team on web-everything/web-everything#7932 (reviewed head `07b5378d6d29454dedaa4e2312e60c088c348cb1`) found these, Claude's re-check confirmed them, and the setting `redTeam.confirmedBreaks` files their class as a follow-up card instead of blocking the PR:

1. `we:scripts/lib/disk-floor.mjs:98` — (failing-input, degraded) A mistyped environment switch silently leaves the floor disabled
   - Scenario: With no platform or tool override, set WE_DISK_FLOOR=onn. Parsing converts the unrecognized value to undefined, so cascade validation records no invalid enabled value and the subsequent fail-closed guard never runs. The loader returns enabled=false, errors=[], invalid=[]. The malformed explicit switch should be rejected or enable the conservative fallback described by the code.
   - Class: live-reproduced (basis: Directly called loadDiskFloorSettings with env.WE_DISK_FLOOR=onn, empty platform/tool layers, and an empty ambient environment; observed the disabled result with no diagnostic.)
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
