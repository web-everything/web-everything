---
kind: story
size: 2
status: open
scope: ["we:src/plateau/engine/forecast.ts"]
dateOpened: "2026-12-20"
tags: []
---

# Red-team follow-ups [live-reproduced, correctness-in-normal-use] from plateauapp/plateau-app#252 (head 3391d08b6)

Filed mechanically by the red-team gate: the post-accept red team on plateauapp/plateau-app#252 (reviewed head `3391d08b69ed3572fbf6abc3e9bd979e2265a624`) found these, Claude's re-check confirmed them, and the setting `redTeam.confirmedBreaks` files their class as a follow-up card instead of blocking the PR:

1. `we:src/plateau/engine/forecast.ts:161` — (correctness-in-normal-use, degraded) Milestone dates can precede reaching the required cumulative work
   - Scenario: Forecast the unchanged sample project with defaultInputs. 'Core flows working' requires 650 additional PRs and receives date 2027-01-18, but the same engine cumulative table contains only 628 PRs on that date. The target is reached on January 19. Likewise, a one-PR milestone with mergedSoFar=0 receives today's date when cumulative work is zero. Round completion forward to the first date meeting the target.
   - Class: live-reproduced (basis: Ran forecast and reconstructed its engine plan and cumulative table; evaluated cumulative work at the returned dates.)
   - Also class: correctness-in-normal-use
   - Claude's re-check: demonstrated break
2. `we:src/plateau/engine/forecast.ts:66` — (edge-case, degraded) Date validation accepts impossible calendar dates
   - Scenario: Set sampleProject.today to "2027-02-31" and pass it through loadProject. Validation succeeds because dayMs normalizes the date. Forecast then returns "2027-02-31" for the completed milestone while calculating future dates from March 3. Values such as "2027-13-01" also pass. Reject dates whose parsed calendar components differ from the supplied year, month and day.
   - Class: live-reproduced (basis: Executed loadProject and forecast with February 31 and month 13; both were accepted and produced forecasts.)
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
