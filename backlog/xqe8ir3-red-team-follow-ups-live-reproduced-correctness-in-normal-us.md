---
kind: story
size: 2
status: open
scope: ["we:src/plateau/data/format.ts"]
dateOpened: "2026-12-30"
tags: []
---

# Red-team follow-ups [live-reproduced, correctness-in-normal-use] from plateauapp/plateau-app#393 (head 1d1939972)

Filed mechanically by the red-team gate: the post-accept red team on plateauapp/plateau-app#393 (reviewed head `1d1939972acd51d6134409763097296d8a8f9bff`) found these, Claude's re-check confirmed them, and the setting `redTeam.confirmedBreaks` files their class as a follow-up card instead of blocking the PR:

1. `we:src/plateau/data/format.ts:293` — (edge-case, degraded) A 30-minute DST rollback makes the hourly chart disagree with its drill-down.
   - Scenario: Set the browser timezone to Australia/Lord_Howe, readAt to 2027-04-03T15:15:00Z, and provide stops at 2027-04-03T14:45:00Z and 2027-04-03T15:10:00Z. By hour displays a link labeled "01:30: 2", but opening it lists only one stop. Across this 30-minute rollback, hourStart is not idempotent, and the chart's elapsed-hour bins disagree with the detail list's keys. Both paths should use consistent intervals so the opened list contains every stop its figure counts.
   - Class: live-reproduced (basis: A read-only Node probe executed the actual byHour.mount and opens.lists.hour implementations with presentation helpers stubbed. It observed the label "01:30: 2" and openedEntries equal to 1.)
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
