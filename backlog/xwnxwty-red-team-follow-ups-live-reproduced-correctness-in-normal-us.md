---
kind: story
size: 2
status: open
scope: ["we:src/plateau/engine/engine.mjs", "we:src/plateau/engine/reference-shape.mjs"]
dateOpened: "2026-12-24"
tags: []
---

# Red-team follow-ups [live-reproduced, correctness-in-normal-use, attacker-same-user] from plateauapp/plateau-app#316 (head 24aba45ff)

Filed mechanically by the red-team gate: the post-accept red team on plateauapp/plateau-app#316 (reviewed head `24aba45ff4a49f46d15257a0fe7ac606d77ee6cc`) found these, Claude's re-check confirmed them, and the setting `redTeam.confirmedBreaks` files their class as a follow-up card instead of blocking the PR:

1. `we:src/plateau/engine/engine.mjs:447` — (edge-case, degraded) A zero reference failure rate disables ejection rework even for accounts with measured failures.
   - Scenario: Clone we:reference-account.json, set state.platform.mqFail to 0, and install it with setReference; it is accepted. Call accountState with one enabled workstation, one subscription seat, and calibration.platform containing mqFail: 0.2 and mqFailScale: 0. Set route to 'fill' and compute. Although parts.ejEff is 0.2, hold.T.ejK and hold.T.eject are both 0, and hold.T.mq remains the clean queue time of 12 minutes. The reference still specifies nonzero ejection rework. Positive account failures should incur that work; an unusable normalization reference should be rejected instead of silently removing
   - Class: live-reproduced (basis: A read-only Node probe reproduced the accepted reference and zero rework at both 0% and 20% account failure rates.)
   - Also class: correctness-in-normal-use
   - Claude's re-check: demonstrated break
2. `we:src/plateau/engine/reference-shape.mjs:138` — (failing-input, degraded) Accepted growth and age values overflow into NaN simulator results.
   - Scenario: Clone we:reference-account.json, set state.value.growth to 100 and state.value.months to 1200, then call setReference. Both values pass validation. Calling simulate(sampleAccount, defaultInputs(sampleAccount)) then returns NaN for the disk limit's demand and share. The growth calculation evaluates 2^1200 as Infinity and subsequent disk arithmetic produces NaN. Validation should reject combinations the calculation cannot represent, or the calculation should return finite results.
   - Class: live-reproduced (basis: A read-only Node probe confirmed successful installation and Number.isNaN returning true for both disk demand and share.)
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
