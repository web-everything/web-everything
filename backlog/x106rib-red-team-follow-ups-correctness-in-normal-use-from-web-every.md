---
kind: story
size: 2
status: open
scope: ["we:scripts/lib/drain-mq-failure-recovery-io.mjs", "we:scripts/lib/drain-queue-safety.mjs"]
dateOpened: "2026-12-02"
tags: []
---

# Red-team follow-ups [correctness-in-normal-use] from web-everything/web-everything#7774 (head 6e36167aa)

Filed mechanically by the red-team gate: the post-accept red team on web-everything/web-everything#7774 (reviewed head `6e36167aaaeb19920ff558be13e83962a6d2bb38`) found these, Claude's re-check confirmed them, and the setting `redTeam.confirmedBreaks` files their class as a follow-up card instead of blocking the PR:

1. `we:scripts/lib/drain-mq-failure-recovery-io.mjs:192` — (edge-case, degraded) A temporary rerun deferral permanently disables the exit in watch mode
   - Scenario: With one failed_checks removal at head H, green PR checks, and a merge-group rerun in progress, queue and complete the recovery offer. The exit defers without claiming either slot. Complete the rerun unsuccessfully, create a fresh guard at H, and offer it during the next watch pass. createMqFailureRouteQueue rejects it because attempted survives beginPass. The probe returned nextReady='ready', secondAdded=false, and zero PUTs; directly invoking the same offer produced one PUT. A temporarily deferred exit should remain eligible on subsequent passes.
   - Class: correctness-in-normal-use (basis: Reproduced with in-memory IO against the checked-out function bodies. we:merge-ai-prs.mjs retains this queue across watch passes, so ordinary rerun completion triggers the failure without concurrent actors.)
   - Claude's re-check: demonstrated break
2. `we:scripts/lib/drain-queue-safety.mjs:1121` — (failing-input, degraded) A pre-spawn throttle refusal is retained as an in-flight rerun
   - Scenario: For an otherwise eligible completed merge-group failure, let the rerun POST wrapper throw gh-throttle's local slot-timeout error with ghThrottled metadata. gh-throttle throws this before spawning gh, so no rerun was submitted. Because the error lacks '(HTTP 4xx)', this catch records a submission anyway. With unchanged completed history, subsequent guards retain requested=true and block refresh indefinitely. The probe still logged 'rerun in flight; refresh deferred 120 of 60 min' two hours later. A known pre-submission refusal should not create an in-flight submission marker.
   - Class: correctness-in-normal-use (basis: Reproduced with the production throttle error shape in an in-memory probe. we:gh-throttle.mjs explicitly throws this error before executing the request; normal local slot contention can therefore trigger the false marker.)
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
