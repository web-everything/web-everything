---
kind: story
size: 2
status: open
scope: ["we:src/plateau/engine/engine.mjs"]
dateOpened: "2026-12-24"
tags: []
---

# Red-team follow-ups [live-reproduced, attacker-same-user] from plateauapp/plateau-app#316 (head 375b65191)

Filed mechanically by the red-team gate: the post-accept red team on plateauapp/plateau-app#316 (reviewed head `375b651916953e5db8978c75fefdca3f7ddebf82`) found these, Claude's re-check confirmed them, and the setting `redTeam.confirmedBreaks` files their class as a follow-up card instead of blocking the PR:

1. `we:src/plateau/engine/engine.mjs:109` — (edge-case, degraded) Validation accepts an incomplete daemon template that inflates forecasts
   - Scenario: Clone the example reference, copy all eight DAEMON_FIELDS from hosts[0] to hosts[1], then delete hosts[0].daemonGb. This remains JSON-compatible and setReference accepts it because hosts[1] is complete. However, accountState selects the first daemon host, copying undefined daemonGb. For one enabled laptop and three subscription seats, with route='fill', compute reports 36.4 changes/day instead of 22 with the complete six-GB daemon template. Validation should require the selected template to be complete, or accountState should select the complete template.
   - Class: live-reproduced (basis: A direct Node probe reproduced acceptance after JSON serialization, undefined daemonGb in the resulting account state, and the forecast increase from 22 to 36.4.)
   - Also class: attacker-same-user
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
