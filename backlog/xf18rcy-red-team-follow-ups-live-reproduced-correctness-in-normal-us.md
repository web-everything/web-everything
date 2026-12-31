---
kind: story
size: 2
status: open
scope: ["we:live-hosted.js"]
dateOpened: "2026-12-31"
tags: []
---

# Red-team follow-ups [live-reproduced, correctness-in-normal-use] from plateauapp/plateau-app#420 (head 2db87b2bc)

Filed mechanically by the red-team gate: the post-accept red team on plateauapp/plateau-app#420 (reviewed head `2db87b2bce74984713f11ed1c6dfd3e6fc11c785`) found these, Claude's re-check confirmed them, and the setting `redTeam.confirmedBreaks` files their class as a follow-up card instead of blocking the PR:

1. `we:live-hosted.js:1040` — (edge-case, degraded) Ended sign-in records outlive their ten-minute retention period when an alarm already exists.
   - Scenario: Send /keep and a capacity delivery at 10:00, then sign out. The sign-out succeeds and records a 10:10 expiry, but keepEnded leaves the existing seven-day alarm unchanged. After 10:10, ordinary reads still leave the expired record stored. Cleanup should bring the alarm forward to the earliest sign-out expiry; dropEnded must also preserve that earlier deadline when other alarms are scheduled.
   - Class: live-reproduced (basis: Reproduced with Node using PlateauLive and the repository's memory-storage harness: sign-out returned 204, the record expired March 10 at 10:10, and the scheduled alarm remained March 17 at 10:00. A read after expiry returned 200 while the expired record remained stored.)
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
