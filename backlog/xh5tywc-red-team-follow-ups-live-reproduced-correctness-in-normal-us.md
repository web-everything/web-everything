---
kind: story
size: 2
status: open
scope: ["we:src/plateau/types/services/moves.ts", "we:src/plateau/types/alerts/sheets/details.ts"]
dateOpened: "2026-12-30"
tags: []
---

# Red-team follow-ups [live-reproduced, correctness-in-normal-use] from plateauapp/plateau-app#403 (head a324237a5)

Filed mechanically by the red-team gate: the post-accept red team on plateauapp/plateau-app#403 (reviewed head `a324237a561f6535624341c07a6de79d22020fb2`) found these, Claude's re-check confirmed them, and the setting `redTeam.confirmedBreaks` files their class as a follow-up card instead of blocking the PR:

1. `we:src/plateau/types/services/moves.ts:15` — (failing-input, degraded) Freshly read silent services lose their action because asOf records last activity
   - Scenario: Read services at 2027-03-10T12:00:00Z with an Indexer log whose last entry is a successful task-timing at 04:00:00Z. The adapter returns x-health='silent' and asOf='2027-03-10T04:00:00.000Z'. Despite the fresh reading and old=false, serviceMoves returns 'Nothing here asks for you.' The one-hour asOf filter suppresses the silent service. It should offer the silent-service check; last activity time should not determine whether the reading is fresh.
   - Class: live-reproduced (basis: A read-only Node probe ran the real services adapter against an in-memory log, then evaluated production serviceMoves with TypeScript annotations removed. It observed the silent record being suppressed.)
   - Also class: correctness-in-normal-use
   - Claude's re-check: demonstrated break
2. `we:src/plateau/types/alerts/sheets/details.ts:86` — (edge-case, degraded) Different alert kinds sharing a display name open the same combined list
   - Scenario: At readAt=2027-03-10T12:00:00Z, provide an ops-wake alert with two occurrences in that hour and a build-wake alert with three. By kind creates separate panels showing two and three, both named 'Messages from jobs'. Both 'Which alerts' links use that display name, and the group selector returns both alerts, totaling five occurrences. Each link should open only the alerts behind its own panel, using a distinct kind identity or consistently combining the panels.
   - Class: live-reproduced (basis: A read-only Node probe evaluated production byKind and the production group-list selector. The separate panels contained one alert each, while selecting either panel's name returned both alert IDs.)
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
