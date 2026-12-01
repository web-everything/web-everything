---
kind: story
size: 2
status: open
scope: ["we:scripts/lib/review-red-team-on-skip.mjs"]
dateOpened: "2026-12-01"
tags: []
---

# Red-team follow-ups [live-reproduced, correctness-in-normal-use] from web-everything/web-everything#7744 (head ac099989c)

Filed mechanically by the red-team gate: the post-accept red team on web-everything/web-everything#7744 (reviewed head `ac099989c42e619370315b400fbd098a6822b8fd`) found these, Claude's re-check confirmed them, and the setting `redTeam.confirmedBreaks` files their class as a follow-up card instead of blocking the PR:

1. `we:scripts/lib/review-red-team-on-skip.mjs:109` — (edge-case, degraded) Completed trusted-accept passes cannot resume unfinished effects
   - Scenario: On head H, run a trusted-accept pass over the stored changes review. Let its seat complete successfully but result-comment publication fail temporarily, leaving a finished flagged status with result ran and one completed ok seat. The planner selects resume, but job admission calls planRedTeamRecovery with trustedAcceptHead H. This guard rejects the existing status, and trustedAcceptRetryWitness rejects the completed seat, so admission returns skip instead of resume. Repeated dispatches cannot reach the runner to finish those effects. Recovery should re-prove acceptance and admit the completed
   - Class: live-reproduced (basis: A read-only Node probe evaluated the checked-out recovery functions in isolation because installed dependencies were unavailable. The exact finished ran status with a completed ok seat returned skip with 'trusted-accept pass needs a head with no red-team state'; the same witness with an ordinary accepting review returned resume. This requires no concurrent mutation.)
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
