---
kind: story
size: 2
status: open
scope: ["we:src/plateau/types/explorer/sums.ts"]
dateOpened: "2027-01-02"
tags: []
---

# Red-team follow-ups [correctness-in-normal-use] from plateauapp/plateau-app#469 (head 907249883)

Filed mechanically by the red-team gate: the post-accept red team on plateauapp/plateau-app#469 (reviewed head `907249883a69a2cdbe37083c2f87d2657c91ed35`) found these, Claude's re-check confirmed them, and the setting `redTeam.confirmedBreaks` files their class as a follow-up card instead of blocking the PR:

1. `we:src/plateau/types/explorer/sums.ts:61` — (edge-case, degraded) Keep session references stable when a colliding run disappears
   - Scenario: Using the we:sums.test.ts fixtures, deliver readSums([member(1), member(2, { id: 'm1' })]) and open Lamp 1 through its generated link. Then deliver readSums([member(1)]). Lamp 1 remains available, but its reference changes from its timestamp-qualified name to 'm1'. runNamed(oldName) now returns undefined, so the open sheet loses its details and the previous link stops working. The reference should continue resolving to Lamp 1 while that session remains present.
   - Class: correctness-in-normal-use (basis: This follows deterministically from sequential snapshots: take() clears the name cache, named() qualifies IDs only while collisions exist, and the sheet redraw resolves its existing reference against the regenerated lookup. No concurrent execution or attacker input is required.)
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
