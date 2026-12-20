---
kind: story
size: 2
status: open
scope: ["we:src/plateau/engine/forecast.ts"]
dateOpened: "2026-12-20"
tags: []
---

# Red-team follow-ups [live-reproduced, correctness-in-normal-use] from plateauapp/plateau-app#252 (head 484b42875)

Filed mechanically by the red-team gate: the post-accept red team on plateauapp/plateau-app#252 (reviewed head `484b4287583829ca3ceb016f5446890f4c5931e5`) found these, Claude's re-check confirmed them, and the setting `redTeam.confirmedBreaks` files their class as a follow-up card instead of blocking the PR:

1. `we:src/plateau/engine/forecast.ts:125` — (edge-case, degraded) Daylight-saving changes alter forecasts for identical project data
   - Scenario: Use sampleProject with today:'2027-11-07' and defaultInputs. Under TZ=UTC, completion is 2027-12-14 and windowEnd is 2028-11-06. Under TZ=America/Toronto, completion becomes 2027-12-12 and windowEnd becomes 2028-11-05. Adding fixed milliseconds to local-midnight dates crosses daylight-saving boundaries and truncates dates. Date-only project inputs should produce the same calendar forecast across timezones and retain the stated 365-day window.
   - Class: live-reproduced (basis: Ran the same exported forecast under both timezone settings and observed different completion dates, cumulative work, and window ends.)
   - Also class: correctness-in-normal-use
   - Claude's re-check: demonstrated break
2. `we:src/plateau/engine/forecast.ts:139` — (failing-input, degraded) Unknown seat plans silently retain the preset subscription capacity
   - Scenario: Set sampleProject.seats to plan:'unknown', count:0, source:'Measured'. loadProject accepts it, and forecasting with defaultInputs returns the unchanged baseline completion of 2027-02-10 and approximately 41,724 PRs. Changing the unknown plan's count to 100 produces identical results because the seat operation is skipped. Expected an unsupported-plan error instead of a credible forecast using unrelated preset seats.
   - Class: live-reproduced (basis: Direct Node probes confirmed successful loading and identical forecasts for unknown-plan counts of zero and 100.)
   - Also class: correctness-in-normal-use
   - Claude's re-check: demonstrated break
3. `we:src/plateau/engine/forecast.ts:66` — (edge-case, degraded) Calendar validation accepts nonexistent dates
   - Scenario: Pass JSON for sampleProject with today:'2027-02-29'. loadProject returns ok:true although 2027 is not a leap year. The engine normalizes the start to March 1, while completed milestone dates retain the nonexistent February 29 string. Expected a readable validation error before forecasting. Month 00, month 13, and February 30 are also accepted.
   - Class: live-reproduced (basis: Executed JSON loading and date-normalization probes; invalid dates passed validation and propagated into forecast output.)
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
