---
kind: story
size: 2
status: open
scope: ["we:tools/live-adapters/send.mjs"]
dateOpened: "2026-12-25"
tags: []
---

# Red-team follow-ups [live-reproduced, theoretical-race] from plateauapp/plateau-app#340 (head 15f8da61e)

Filed mechanically by the red-team gate: the post-accept red team on plateauapp/plateau-app#340 (reviewed head `15f8da61e78cf613b28ee2d4111356a11b560063`) found these, Claude's re-check confirmed them, and the setting `redTeam.confirmedBreaks` files their class as a follow-up card instead of blocking the PR:

1. `we:tools/live-adapters/send.mjs:707` — (edge-case, degraded) A rollback can silently lose the size-refusal notice for an hour
   - Scenario: First deliver an empty services snapshot to the new site, learning x-reading-codes: yes. Roll back the site immediately before the next delivery, with no intervening heartbeat. Deliver a services snapshot containing 150,000 {scheduleId: "job-a"} records: its transformed body is 4,350,158 bytes and receives 413. The sender then sends problem: too-large, which the older site rejects with 422. Although that response clears the capability flag, tell() treats the rejection as settled and schedules another attempt 3,600 seconds later. The previous snapshot remains without a problem marker. The sende
   - Class: live-reproduced (basis: Reproduced with the actual startSender and PlateauLive size check, using in-memory filesystem/storage adapters and an older-site compatibility stub that removes the capability header and rejects too-large. Observed statuses 204, 413, 422; the resulting retry delay was 3,600 seconds and stored metadata had no problem.)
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
