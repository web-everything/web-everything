---
kind: story
size: 2
status: open
scope: ["we:live-hosted.js"]
dateOpened: "2026-12-31"
tags: []
---

# Red-team follow-ups [live-reproduced, coverage-or-style, theoretical-race] from plateauapp/plateau-app#417 (head da71ae41f)

Filed mechanically by the red-team gate: the post-accept red team on plateauapp/plateau-app#417 (reviewed head `da71ae41f9731e4ae9d1d2fd3833e9ee8227bfcb`) found these, Claude's re-check confirmed them, and the setting `redTeam.confirmedBreaks` files their class as a follow-up card instead of blocking the PR:

1. `we:live-hosted.js:1040` — (edge-case, degraded) An existing alarm postpones deletion of expired sign-out marks for days.
   - Scenario: Read the page, then sign out. keepEnded only schedules cleanup when no alarm exists, so the existing counts alarm remains. In the probe, signing out on March 10 stored a mark expiring at 10:10 but left cleanup scheduled for April 19. Staggered sign-outs also reproduce this through dropEnded, which preserves a later counts alarm. Cleanup should advance the alarm to the earliest mark expiry.
   - Class: live-reproduced (basis: A read-only Node probe using PlateauLive and the repository memory harness reproduced both sequences and inspected the stored marks and alarm timestamps.)
   - Also class: coverage-or-style
   - Claude's re-check: demonstrated break
2. `we:live-hosted.js:994` — (edge-case, degraded) A sign-in that expires during the new storage read still gets a socket.
   - Scenario: Start a socket request with x-signed-until 100 milliseconds ahead. Hold the new storage.get('ended') operation, advance time by 200 milliseconds, then release it. connect calls acceptWebSocket and upgrade even though the sign-in has expired, leaving the socket open until another event checks it. Recheck until against the fresh timestamp after the await and refuse the expired request.
   - Class: live-reproduced (basis: A read-only Node probe paused the actual fetch path at storage.get('ended'). After advancing the clock past expiry, it observed one accepted socket with readyState 1 and the upgrade callback invoked.)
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
