---
kind: story
size: 2
status: open
scope: ["we:src/plateau/types/explorer/sums.ts"]
dateOpened: "2027-01-02"
tags: []
---

# Red-team follow-ups [correctness-in-normal-use] from plateauapp/plateau-app#469 (head 8388bb594)

Filed mechanically by the red-team gate: the post-accept red team on plateauapp/plateau-app#469 (reviewed head `8388bb594cbdb82009a088678e8fcc9d6404aeae`) found these, Claude's re-check confirmed them, and the setting `redTeam.confirmedBreaks` files their class as a follow-up card instead of blocking the PR:

1. `we:src/plateau/types/explorer/sums.ts:59` — (edge-case, degraded) Removing a duplicate invalidates the surviving session’s open sheet
   - Scenario: Deliver two sum runs with id 'm1', starting at '2027-03-09T00:00:00.000Z' and '2027-02-24T00:00:00.000Z', with neither on the map. Open the newer run: its identity is 'm1(at)1804550400000'. Deliver another snapshot containing only that newer run. Its identity becomes 'm1', so runNamed('m1(at)1804550400000') returns undefined and sessionDetail returns null. The open sheet becomes unavailable even though its session remains present; revisiting its saved link also fails. The surviving session’s existing link should continue resolving to that session.
   - Class: correctness-in-normal-use (basis: A normal refresh of the 14-day feed can remove the older duplicate while retaining the newer session. A read-only Node probe of the changed naming expressions confirmed that the existing identity disappears after this transition. No race or attacker is required.)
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
