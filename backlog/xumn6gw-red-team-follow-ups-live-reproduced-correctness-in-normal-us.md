---
kind: story
size: 2
status: open
scope: ["we:src/plateau/types/services/moves.ts", "we:src/plateau/types/alerts/sheets/details.ts"]
dateOpened: "2026-12-30"
tags: []
---

# Red-team follow-ups [live-reproduced, correctness-in-normal-use] from plateauapp/plateau-app#403 (head ea31d1374)

Filed mechanically by the red-team gate: the post-accept red team on plateauapp/plateau-app#403 (reviewed head `ea31d1374a4f8f28c11e2801fbb582dbf6f9b74b`) found these, Claude's re-check confirmed them, and the setting `redTeam.confirmedBreaks` files their class as a follow-up card instead of blocking the PR:

1. `we:src/plateau/types/services/moves.ts:15` — (failing-input, degraded) Freshly read silent services are excluded because asOf records their last activity
   - Scenario: At 12:00, read a service log containing successful passes at 07:00, 07:30 and 08:00, with no later activity or stop message. The actual adapter returns x-health='silent', asOf=08:00 and x-lastLineAt=08:00. Calling serviceMoves with readAt=12:00 and old=false returns 'Nothing here asks for you.' The one-hour asOf filter rejects the service even though its log was freshly read. It should offer the silent-service check and message; reading freshness must be distinguished from last activity.
   - Class: live-reproduced (basis: A read-only Node probe passed actual adapter output into the new serviceMoves implementation with TypeScript annotations erased. Changing only asOf to the reading time restored the expected check and message.)
   - Also class: correctness-in-normal-use
   - Claude's re-check: demonstrated break
2. `we:src/plateau/types/alerts/sheets/details.ts:86` — (edge-case, degraded) Alert kinds with the same display name open a combined drill-down
   - Scenario: Supply two alerts within the current hour: x-kind='ops-wake' with three occurrences and x-kind='review-wake' with one. Both kinds receive the display name 'Messages from jobs', while byKind creates separate panels showing three and one. Both 'Which alerts' links identify the group by that display name, and this selector returns both alerts, totaling four occurrences. Each link should identify its specific kind, or the view should aggregate both kinds into one matching panel.
   - Class: live-reproduced (basis: A read-only Node probe executed the new byKind implementation and the exact group selector with these records. It observed separate totals of three and one, followed by a drill-down containing both alerts and four occurrences.)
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
