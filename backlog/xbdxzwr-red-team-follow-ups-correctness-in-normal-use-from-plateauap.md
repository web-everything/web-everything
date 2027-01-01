---
kind: story
size: 2
status: open
scope: ["we:src/plateau/data/live.ts"]
dateOpened: "2027-01-01"
tags: []
---

# Red-team follow-ups [correctness-in-normal-use] from plateauapp/plateau-app#432 (head 124456c57)

Filed mechanically by the red-team gate: the post-accept red team on plateauapp/plateau-app#432 (reviewed head `124456c577d0aef0665fcb38f5c7a108b9563195`) found these, Claude's re-check confirmed them, and the setting `redTeam.confirmedBreaks` files their class as a follow-up card instead of blocking the PR:

1. `we:src/plateau/data/live.ts:554` — (edge-case, degraded) Capacity timestamps trigger unnecessary reloads of kept pages
   - Scenario: Show an open capacity snapshot containing an x-recorder record with data.x-to equal to 2027-01-01T12:00:00.000Z, navigate away, then return after x-to advances to 2027-01-01T12:01:00.000Z with all words unchanged. SAYS_WHEN does not recognize x-to or x-from, so wordsOf retains these timestamps. textsStand consequently returns false and the page reloads. Timestamp-only changes should allow the kept page to reappear, as already happens for time and startedAt.
   - Class: correctness-in-normal-use (basis: The capacity adapter emits these interval timestamps at we:tools/live-adapters/adapters/capacity.mjs:474. Read-only probes confirmed both example snapshots pass openFits and the new timestamp predicate retains x-to as words. The comparison and reload path establish the consequence; browser integration was not executed.)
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
