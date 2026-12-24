---
kind: story
size: 2
status: open
scope: ["we:src/plateau/engine/engine.mjs"]
dateOpened: "2026-12-24"
tags: []
---

# Red-team follow-ups [live-reproduced, attacker-same-user] from plateauapp/plateau-app#316 (head d76929631)

Filed mechanically by the red-team gate: the post-accept red team on plateauapp/plateau-app#316 (reviewed head `d76929631b51a19ad636f20b2c55407f6c846f01`) found these, Claude's re-check confirmed them, and the setting `redTeam.confirmedBreaks` files their class as a follow-up card instead of blocking the PR:

1. `we:src/plateau/engine/engine.mjs:53` — (failing-input, degraded) The new reference loader accepts metered hosts whose costs are calculated as zero.
   - Scenario: Clone we:reference-account.json and replace state.compute.options[0] with an object containing id 'runner-a', kind 'meter', and perVcpuMin 0.01. setReference accepts it. compute(presetToday()) reports month = 0 while runner-a is on with CPU utilization approximately 0.1947. optMonthly handles only rented and owned options, so the metered price is ignored. Accepted metered options should contribute their usage cost, or be rejected as unsupported.
   - Class: live-reproduced (basis: Observed zero monthly cost for the accepted metered reference; a rented option with monthly 123 on the same host correctly produced month = 123.)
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
