---
kind: story
size: 2
status: open
scope: ["we:src/plateau/delivery-live.ts"]
dateOpened: "2027-01-01"
tags: []
---

# Red-team follow-ups [live-reproduced, correctness-in-normal-use] from plateauapp/plateau-app#438 (head ac43b6bdd)

Filed mechanically by the red-team gate: the post-accept red team on plateauapp/plateau-app#438 (reviewed head `ac43b6bdd8704e335ac43babc30765fe04d0f338`) found these, Claude's re-check confirmed them, and the setting `redTeam.confirmedBreaks` files their class as a follow-up card instead of blocking the PR:

1. `we:src/plateau/delivery-live.ts:171` — (edge-case, degraded) A midnight DST transition makes Delivery’s total disagree with its chart.
   - Scenario: Use America/Santiago at September 5, 2027, noon, with one change merged August 29 at 00:30 local time. Midnight on September 5 normalizes to 01:00; subtracting seven dates preserves that hour. wholeDays excludes the merge, displaying 0 beneath a chart whose total is 1. The interval should begin August 29 at 00:00 and count the merge.
   - Class: live-reproduced (basis: A read-only Node probe replaying the production date and filtering logic under TZ=America/Santiago returned chartTotal=1 and newQuietTotal=0, with the filter starting at 01:00.)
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
