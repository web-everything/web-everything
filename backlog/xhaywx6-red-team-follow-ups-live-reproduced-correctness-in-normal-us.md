---
kind: story
size: 2
status: open
scope: ["we:scripts/operations/fix-run.mjs"]
dateOpened: "2026-12-29"
tags: []
---

# Red-team follow-ups [live-reproduced, correctness-in-normal-use] from web-everything/web-everything#8176 (head 2591def63)

Filed mechanically by the red-team gate: the post-accept red team on web-everything/web-everything#8176 (reviewed head `2591def63119d81be9e46271c9a06a078d6b8a04`) found these, Claude's re-check confirmed them, and the setting `redTeam.confirmedBreaks` files their class as a follow-up card instead of blocking the PR:

1. `we:scripts/operations/fix-run.mjs:1192` — (failing-input, degraded) Superseded check failures are mistaken for new repair work.
   - Scenario: An unexpired debt matches the current head, with no new requests or conflicts. statusCheckRollup contains unit FAILURE completed at 10:00 and its replacement unit SUCCESS completed at 11:00. Payment returns paid=true,newJob=true because it scans both runs. fixBegin consequently retains the claim and permits an unnecessary repair instead of returning earlier-repair-paid. Classifying the latest run per check should produce newJob=false.
   - Class: live-reproduced (basis: An isolated probe of the unchanged runFixCli body, with injected GitHub/store IO and unused imports stubbed, returned newJob=false for the success alone and true when its superseded failure was included. The repository's collapseRollupToLatestPerName returned only SUCCESS.)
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
