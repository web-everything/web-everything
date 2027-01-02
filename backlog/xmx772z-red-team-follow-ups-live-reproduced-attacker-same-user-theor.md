---
kind: story
size: 2
status: open
scope: ["we:src/plateau/types/explorer/group.ts", "we:src/plateau/types/explorer/progress-view.ts"]
dateOpened: "2027-01-02"
tags: []
---

# Red-team follow-ups [live-reproduced, attacker-same-user, theoretical-race] from plateauapp/plateau-app#459 (head 8e0b2384d)

Filed mechanically by the red-team gate: the post-accept red team on plateauapp/plateau-app#459 (reviewed head `8e0b2384d06da4af63c600a17a83470e086256f5`) found these, Claude's re-check confirmed them, and the setting `redTeam.confirmedBreaks` files their class as a follow-up card instead of blocking the PR:

1. `we:src/plateau/types/explorer/group.ts:66` — (failing-input, degraded) Unescaped grouping keys merge distinct kinds of work.
   - Scenario: Create product code 'shop' and two sessions assigned to it, with kinds 'Build' and 'Build/code:shop'. Select 'By kind of work'. Both generate the code 'work:Build/code:shop', so codes.set overwrites one node. The result has one top-level kind containing both sessions instead of two separate kinds with a Shop child each. Encode key segments or use collision-free composite identifiers.
   - Class: live-reproduced (basis: Executed grouped with the real sums implementation, removing only TypeScript annotations. Observed one top-level branch containing both sessions. The reader accepts arbitrary string category names.)
   - Also class: attacker-same-user
   - Claude's re-check: demonstrated break
2. `we:src/plateau/types/explorer/progress-view.ts:38` — (edge-case, degraded) Future-dated sessions appear inside the preceding 20-minute window.
   - Scenario: Supply a reading timestamp of 2027-03-04T15:00:00Z and a session ending at 2027-03-05T15:00:00Z, as can happen after correcting a reader's clock backwards. 'In progress' lists that session under 'Not finished', although its last line is outside the 20 minutes before the reading. Apply an upper bound of readAt or identify the timestamp inconsistency separately.
   - Class: live-reproduced (basis: Executed progressPage with rendering and formatting dependencies stubbed; the future-dated session appeared in the returned list. The filter checks only the lower bound, and the log reader retains maximum log timestamps without clamping them to the reading time.)
   - Also class: theoretical-race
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
