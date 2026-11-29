---
kind: story
size: 2
status: open
scope: ["we:scripts/conveyor/review-referral-hold.mjs"]
dateOpened: "2026-11-29"
tags: []
---

# Red-team follow-ups [live-reproduced, correctness-in-normal-use] from web-everything/web-everything#7653 (head c6e0bbf4c)

Filed mechanically by the red-team gate: the post-accept red team on web-everything/web-everything#7653 (reviewed head `c6e0bbf4cadc3bfa0574251a62f1ba2f47a44d44`) found these, Claude's re-check confirmed them, and the setting `redTeam.confirmedBreaks` files their class as a follow-up card instead of blocking the PR:

1. `we:scripts/conveyor/review-referral-hold.mjs:778` — (failing-input, degraded) The recommended operator re-arm is refused for the captured PR state
   - Scenario: Use scenario(api, CAPTURED_OPTIONS), then pass its labels, head and referralHold to planOperatorControl('rearm', ...) with valid operator attribution. The new diagnostic promises that an operator re-arm runs the owed advisory, but the production planner returns action='noop', steps=[], and reason='neither review:changes nor review:accepted is live'. Its wake fallback explicitly excludes review:human. Consequently, following the guidance leaves the PR paused. The recovery test hides this mismatch by directly appending REARM_COMMENT_MARKER instead of exercising the operator operation. The suppor
   - Class: live-reproduced (basis: Observed in a read-only Node probe using the checked-out production scenario, decideRearm and planOperatorControl. The fixture's exact labels produced both the new recovery promise and the operator planner's no-op refusal.)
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
