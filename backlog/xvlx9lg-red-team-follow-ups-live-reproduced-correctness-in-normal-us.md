---
kind: story
size: 2
status: open
scope: ["we:src/plateau/engine/forecast.ts", "we:src/plateau/engine/engine.mjs"]
dateOpened: "2026-12-20"
tags: []
---

# Red-team follow-ups [live-reproduced, correctness-in-normal-use] from plateauapp/plateau-app#252 (head a0ff18faa)

Filed mechanically by the red-team gate: the post-accept red team on plateauapp/plateau-app#252 (reviewed head `a0ff18faa942bb075234941a03c0247741d22ca5`) found these, Claude's re-check confirmed them, and the setting `redTeam.confirmedBreaks` files their class as a follow-up card instead of blocking the PR:

1. `we:src/plateau/engine/forecast.ts:144` — (failing-input, degraded) Positive seat counts can leave supported plans disabled
   - Scenario: Load sampleProject with seats.plan='claudeapi' and seats.count=1, then forecast using defaultInputs. Validation succeeds, but the preset provider starts disabled with count=1. The generated seat operation has n=0, so ptApply never enables it. Forecast work remains 41724.52 PRs; enabling that same single account produces 42585.88 PRs. A supported positive seat count should activate the selected provider. openweight and local1 have the same activation problem.
   - Class: live-reproduced (basis: Read-only Node probes reproduced the accepted input, disabled provider after ptApply, and cumulative-work difference after enabling that provider.)
   - Also class: correctness-in-normal-use
   - Claude's re-check: demonstrated break
2. `we:src/plateau/engine/engine.mjs:1509` — (edge-case, degraded) Daylight-saving transitions change forecast dates and shorten the window
   - Scenario: Forecast sampleProject with today='2027-11-07' in separate processes. Under TZ=UTC, planDone.date is '2027-12-14' and windowEnd is '2028-11-06'. Under TZ=America/Toronto, they become '2027-12-12' and '2028-11-05'. Local-midnight date parsing combined with fixed 24-hour arithmetic crosses the fallback transition and loses calendar days. Identical date-only inputs should produce identical forecasts and retain the stated 365-day window.
   - Class: live-reproduced (basis: Reproduced in fresh Node processes with explicit UTC and America/Toronto time zones; both completion dates and cumulative work differed.)
   - Also class: correctness-in-normal-use
   - Claude's re-check: demonstrated break
3. `we:src/plateau/engine/forecast.ts:66` — (failing-input, degraded) Impossible calendar dates pass project validation
   - Scenario: Pass JSON for sampleProject with today='2027-02-30' to loadProject. It returns ok=true because dayMs normalizes the nonexistent date to March 2. Forecast then returns dates calculated from March 2 while completed milestone dates retain the invalid '2027-02-30' string. Values such as '2027-00-01' and '2027-13-01' also pass. These malformed dates should return a readable validation error.
   - Class: live-reproduced (basis: Read-only Node probes confirmed all three invalid dates were accepted and produced forecasts instead of validation errors.)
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
