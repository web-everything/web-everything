---
kind: story
size: 2
status: open
scope: ["we:src/plateau/types/services/moves.ts", "we:src/plateau/types/alerts/views.ts"]
dateOpened: "2026-12-30"
tags: []
---

# Red-team follow-ups [correctness-in-normal-use] from plateauapp/plateau-app#403 (head 954bcef0c)

Filed mechanically by the red-team gate: the post-accept red team on plateauapp/plateau-app#403 (reviewed head `954bcef0ca43eae0725e0854603272a45029a013`) found these, Claude's re-check confirmed them, and the setting `redTeam.confirmedBreaks` files their class as a follow-up card instead of blocking the PR:

1. `we:src/plateau/types/services/moves.ts:16` — (failing-input, degraded) Fresh readings suppress silent services once their last activity is over an hour old
   - Scenario: Read a service at 2027-03-10T12:00Z whose successful passes occurred at 09:30, 09:40 and 09:50, with no subsequent activity or intentional stop. The production adapter returns x-health='silent' and asOf=09:50. The new one-hour asOf gate excludes it, so the prompt says 'Nothing here asks for you.' A fresh reading of this silent service should offer the advertised check request; asOf here records last activity, not when the log was read.
   - Class: correctness-in-normal-use (basis: A read-only Node probe of the production adapter produced this exact silent record, and the new askable predicate rejected it. This occurs during ordinary monitoring without concurrency or an attacker.)
   - Claude's re-check: demonstrated break
2. `we:src/plateau/types/alerts/views.ts:353` — (edge-case, degraded) Different alert kinds sharing a display name open the same combined list
   - Scenario: Provide two recent alerts with x-kind values 'ops-wake' and 'build-wake', with counts 2 and 3. byKind groups them separately by raw kind, but both display names are 'Messages from jobs'. Both 'Which alerts' links therefore have the same address. The group list filters by display name and returns both alerts, totaling five occurrences, behind either chart. Each link should return only its chart's alerts, or the chart should combine those kinds consistently.
   - Class: correctness-in-normal-use (basis: The production groupOfKind helper returns 'Messages from jobs' for both inputs, confirmed by a read-only Node probe. The chart groups by x-kind while the destination filters by the shared name, deterministically combining distinct chart populations.)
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
