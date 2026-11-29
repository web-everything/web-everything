---
kind: story
size: 2
status: open
scope: ["we:scripts/conveyor/review-referral-hold.mjs"]
dateOpened: "2026-11-29"
tags: []
---

# Red-team follow-ups [live-reproduced, correctness-in-normal-use] from web-everything/web-everything#7564 (head a57e174fe)

Filed mechanically by the red-team gate: the post-accept red team on web-everything/web-everything#7564 (reviewed head `a57e174fe7bf4aa10243e9dc96c23fabbf16863e`) found these, Claude's re-check confirmed them, and the setting `redTeam.confirmedBreaks` files their class as a follow-up card instead of blocking the PR:

1. `we:scripts/conveyor/review-referral-hold.mjs:737` — (edge-case, degraded) A malformed published advisory on the current head incorrectly authorizes another review.
   - Scenario: Use the supplied scenario fixture with one completed review and one counted attempt. Supply a trusted current-head advisory with outcome changes, removing only its **Verdict:** line, and leave advisory outcome labels absent. reviewedHeadsOf still returns the full live head and verdictJudged returns true, but latestAdvisory returns null. Auto-resolution consequently returns resume with advisoryOwed=true, and the planner dispatches another review with reason referral-hold-resumed. The existing published current-head evidence should retain the pause for publication repair or operator inspection,
   - Class: live-reproduced (basis: Executed the supplied fixture through production eligibility and planner functions. Observed current-head verdict coverage alongside a new review dispatch and no refusals. The new predicate checks headed-note ordering but omits whether that headed evidence already judged the live head.)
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
