---
kind: story
size: 2
status: open
scope: ["we:tools/live-adapters/adapters/reviews.mjs", "we:src/plateau/types/reviews/model.ts", "we:live-hosted.js"]
dateOpened: "2026-12-25"
tags: []
---

# Red-team follow-ups [live-reproduced, correctness-in-normal-use] from plateauapp/plateau-app#337 (head 2aa32a485)

Filed mechanically by the red-team gate: the post-accept red team on plateauapp/plateau-app#337 (reviewed head `2aa32a485213070dccd1369fec5318600c49a65a`) found these, Claude's re-check confirmed them, and the setting `redTeam.confirmedBreaks` files their class as a follow-up card instead of blocking the PR:

1. `we:tools/live-adapters/adapters/reviews.mjs:153` — (failing-input, degraded) Review-log aliases remain separate without a closing or build anchor
   - Scenario: With empty closing/build logs, record a judge-start and NOT-CLOSE response for Widget at 10:00/10:05, followed by a judge-start and CLOSE response for Widget-review at 11:00/11:05. The adapter produces separate cards, and sentBack returns Widget. Under the stated policy that review-only suffixes are aliases unless closings/builds establish independent steps, the later pass should resolve the earlier send-back and yield zero. The exact-name lookup matches Widget-review itself before considering Widget.
   - Class: live-reproduced (basis: A read-only Node probe passed these four events through the actual adapter and sentBack function; it returned separate Widget and Widget-review cards and one outstanding send-back.)
   - Also class: correctness-in-normal-use
   - Claude's re-check: demonstrated break
2. `we:src/plateau/types/reviews/model.ts:38` — (edge-case, degraded) A report at millisecond 999 defeats closing-time precedence
   - Scenario: For the same card, supply a completed failed judge report ending at 2026-03-10T11:00:00.999Z and a passing closing recorded at 2026-03-10T11:00:00Z. sentBack returns one. The documented ordering treats a whole-second closing as later than reports within that second, so it should return zero. Adding 999 makes these entries tie, and the tie-breaker selects the failure. An otherwise identical report ending at .998Z correctly returns zero.
   - Class: live-reproduced (basis: A read-only Node probe called the actual sentBack function for both millisecond values and observed counts of zero at 998 and one at 999.)
   - Also class: correctness-in-normal-use
   - Claude's re-check: demonstrated break
3. `we:live-hosted.js:580` — (edge-case, degraded) Shortening retention leaves the previous deletion alarm unchanged
   - Scenario: Deliver capacity and services under default seven-day retention, then recreate the object over the same storage with LIVE_KEEP_DAYS set to services:1. At day 0.5, confirm only capacity through /still, then stop sending. At day 1.5, /v1/services returns 404, but meta:services remains stored and the deletion alarm is still scheduled for day seven. The shortened retention should schedule deletion at the new one-day deadline; currently the stored snapshot survives beyond the configured retention period.
   - Class: live-reproduced (basis: A read-only Node probe used PlateauLive with the repository's in-memory storage harness. After the setting change and successful /still request, it observed the original day-seven alarm and the expired services metadata still present at day 1.5.)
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
