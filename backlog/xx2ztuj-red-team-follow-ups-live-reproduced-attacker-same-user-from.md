---
kind: story
size: 2
status: open
scope: ["we:src/plateau/engine/reference-shape.mjs"]
dateOpened: "2026-12-25"
tags: []
---

# Red-team follow-ups [live-reproduced, attacker-same-user] from plateauapp/plateau-app#343 (head 4677ff52e)

Filed mechanically by the red-team gate: the post-accept red team on plateauapp/plateau-app#343 (reviewed head `4677ff52e1164972594827ec3fbb61d8d57fd9f7`) found these, Claude's re-check confirmed them, and the setting `redTeam.confirmedBreaks` files their class as a follow-up card instead of blocking the PR:

1. `we:src/plateau/engine/reference-shape.mjs:138` — (failing-input, degraded) Accepted reference settings produce NaN disk usage in the simulator
   - Scenario: Clone we:reference-account.json and change only state.value.months to 1200 and state.value.growth to 1000000. setReference accepts this input. Calling simulate(sampleAccount, defaultInputs(sampleAccount)) then returns a disk limit with demand: NaN and share: NaN because compounded growth overflows. These settings should be rejected with a clear validation error, or calculation should handle overflow without returning NaN.
   - Class: live-reproduced (basis: Reproduced through direct Node imports of the checked-out engine and simulator. Reduced the failing reference to these two changes; all other reference and sample-account fields remained unchanged.)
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
