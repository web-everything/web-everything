---
kind: story
size: 2
status: open
scope: ["we:scripts/operations/review-extra-seats.mjs"]
dateOpened: "2027-01-02"
tags: []
---

# Red-team follow-ups [live-reproduced, correctness-in-normal-use] from web-everything/web-everything#8402 (head edcb9b45b)

Filed mechanically by the red-team gate: the post-accept red team on web-everything/web-everything#8402 (reviewed head `edcb9b45b86b6ba3b1a60a4ecd1d9826292aa032`) found these, Claude's re-check confirmed them, and the setting `redTeam.confirmedBreaks` files their class as a follow-up card instead of blocking the PR:

1. `we:scripts/operations/review-extra-seats.mjs:2283` — (edge-case, degraded) The running-status write recreates missing evidence before retry admission checks it.
   - Scenario: Start with one unparseable red-team row for the head, no status file, and no retry marker. Invoke the normal or early pass with recording and publication enabled. The preceding redTeamStatus call creates running status, so spendRedTeamRetry admits the retry and runSeat executes. Missing status evidence should refuse admission, as the new helper and regression test claim.
   - Class: live-reproduced (basis: An isolated read-only probe executed the actual speculateRedTeam and spendRedTeamRetry function bodies with in-memory filesystem and provider IO. The helper initially returned false for missing status; the runner then recreated status, took the marker, called runSeat once, and returned speculated. Full module tests were blocked by missing dependencies.)
   - Also class: correctness-in-normal-use
   - Claude's re-check: demonstrated break
2. `we:scripts/operations/review-extra-seats.mjs:2281` — (edge-case, degraded) An unreadable scorecard store bypasses an already-spent retry marker.
   - Scenario: Leave the head's retry marker and status retryCount of 1 intact, but make the scorecard JSON unreadable. The strict read throws and the existing lenient fallback supplies an empty records list. redTeamNextPassIsRetry then returns false, so admission never checks the spent marker and another model call launches. The durable spend should continue to refuse further calls when scorecard evidence is unreadable.
   - Class: live-reproduced (basis: An isolated read-only probe of the actual runner and retry-helper bodies supplied a throwing strict store read, an empty lenient read, and an existing marker with retryCount 1. Direct admission returned false, but the runner called runSeat once without invoking admission and returned speculated. Filesystem and provider IO were in memory.)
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
