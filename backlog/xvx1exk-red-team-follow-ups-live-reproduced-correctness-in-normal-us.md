---
kind: story
size: 2
status: open
scope: ["we:live-hosted.js", "we:tools/live-adapters/send.mjs"]
dateOpened: "2026-12-25"
tags: []
---

# Red-team follow-ups [live-reproduced, correctness-in-normal-use] from plateauapp/plateau-app#340 (head e8dab228e)

Filed mechanically by the red-team gate: the post-accept red team on plateauapp/plateau-app#340 (reviewed head `e8dab228e421693934527d1f7ac554c1ef89d833`) found these, Claude's re-check confirmed them, and the setting `redTeam.confirmedBreaks` files their class as a follow-up card instead of blocking the PR:

1. `we:live-hosted.js:523` — (edge-case, degraded) Resending a future-dated cached snapshot with a problem renews its retention.
   - Scenario: At server time 2026-03-10T10:00:00Z, deliver services number 1 with readAt=2026-04-09T10:00:00Z, representing a sender clock set ahead. On March 16, resend the identical snapshot as number 2 with problem=source-unread. Its hash remains unchanged, but seen.at.services advances six days. On March 17, GET /v1/services still returns 200 and the alarm retains the snapshot until March 23. The problem delivery should preserve the original retention timestamp and the reading should expire March 17.
   - Class: live-reproduced (basis: Reproduced with actual PlateauLive, gzip requests, the repository's memory storage harness, and a controlled server clock. Confirmed identical snapshot hashes, the advanced timestamp, HTTP 200 after expiry, and retained parts after the alarm.)
   - Also class: correctness-in-normal-use
   - Claude's re-check: demonstrated break
2. `we:tools/live-adapters/send.mjs:652` — (failing-input, cosmetic) An oversized first delivery is reported as not-figures despite the site's capability header.
   - Scenario: Start a sender and make its first delivery an oversized reviews snapshot. Reproduced with 12,000 done judge records containing three timestamps, durationMs=1000, outcome=no-change, verdict=unknown, reason=inconclusive, detail=parked, and round=1000; the transmitted JSON was 4,236,156 bytes. PlateauLive returns 413 with x-reading-codes=yes, but deliver excludes 413 from capability handling. The sender consequently sends problem=not-figures, which the site stores, and schedules its next attempt an hour later. It should honor the advertised capability and send too-large.
   - Class: live-reproduced (basis: Observed using actual startSender and PlateauLive with in-memory filesystem and reader fixtures. The real gzip requests produced 413 with the capability header, followed by an accepted not-figures problem; the persisted sender state scheduled an hourly retry.)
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
