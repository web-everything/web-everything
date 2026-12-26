---
kind: story
size: 2
status: open
scope: ["we:src/plateau/data/detail.ts"]
dateOpened: "2026-12-25"
tags: []
---

# Red-team follow-ups [live-reproduced, correctness-in-normal-use] from plateauapp/plateau-app#347 (head 56d937e0d)

Filed mechanically by the red-team gate: the post-accept red team on plateauapp/plateau-app#347 (reviewed head `56d937e0dc929156824f6767a8aed80c9eacb141`) found these, Claude's re-check confirmed them, and the setting `redTeam.confirmedBreaks` files their class as a follow-up card instead of blocking the PR:

1. `we:src/plateau/data/detail.ts:371` — (edge-case, degraded) Completed reviews appear to happen in the future when Plan's snapshot is older.
   - Scenario: Keep a Plan snapshot with readAt 2026-03-10T10:00:00Z, then receive a Reviews snapshot containing a completed review endedAt 2026-03-10T11:00:00Z for that step. At noon, open the step's details. Its completed review says 'in 1 h' because every detail uses Plan's readAt, despite Reviews arriving independently. It should show a past age using the current live reference time; historical details should retain their selected-time reference.
   - Class: live-reproduced (basis: A read-only Node probe executing the PR's Plan resolver and actual shared formatter returned 'in 1 h'; the same formatter at noon returned '1 h ago'. The reader retains unchanged snapshots, so independent snapshot timestamps occur in normal use.)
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
