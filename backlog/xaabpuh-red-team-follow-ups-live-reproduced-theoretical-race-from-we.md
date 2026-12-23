---
kind: story
size: 2
status: open
scope: ["we:scripts/lib/disk-floor.mjs"]
dateOpened: "2026-12-23"
tags: []
---

# Red-team follow-ups [live-reproduced, theoretical-race] from web-everything/web-everything#7932 (head f03ad788a)

Filed mechanically by the red-team gate: the post-accept red team on web-everything/web-everything#7932 (reviewed head `f03ad788a4622f28c5ae0687d81f0202e5c75ab4`) found these, Claude's re-check confirmed them, and the setting `redTeam.confirmedBreaks` files their class as a follow-up card instead of blocking the PR:

1. `we:scripts/lib/disk-floor.mjs:62` — (edge-case, degraded) A statfs failure suppresses the floor-off health alert
   - Scenario: With the floor disabled, make statfs throw EIO during the health-watch probe. Because admission allows starts, this catch rethrows and discards the known floor-off state. The watch records a probe error, and runHealthTick skips disk-space entirely: no disk-space::disk-floor episode opens. Returning freeGb:null together with the floor-off state should preserve the promised alert even when free space is unreadable.
   - Class: live-reproduced (basis: A read-only Node probe exercised the exported probeDiskSpace and runHealthTick with disabled-floor admission and injected statfs EIO. The readable control opened disk-space::disk-floor; the EIO case produced no transitions and skipped disk-space because diskSpace was missing. No physical filesystem fault was induced.)
   - Also class: theoretical-race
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
