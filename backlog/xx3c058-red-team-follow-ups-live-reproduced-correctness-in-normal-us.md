---
kind: story
size: 2
status: open
scope: ["we:scripts/ci/__tests__/shard-assign.test.mjs"]
dateOpened: "2026-12-25"
tags: []
---

# Red-team follow-ups [live-reproduced, correctness-in-normal-use] from web-everything/web-everything#7975 (head f15c8dabf)

Filed mechanically by the red-team gate: the post-accept red team on web-everything/web-everything#7975 (reviewed head `f15c8dabfd434cebdbec5a377461d69754e35118`) found these, Claude's re-check confirmed them, and the setting `redTeam.confirmedBreaks` files their class as a follow-up card instead of blocking the PR:

1. `we:scripts/ci/__tests__/shard-assign.test.mjs:101` — (edge-case, degraded) Case-only renames fail freshness even when the replacement remains discovered.
   - Scenario: Rename a timed we:scripts/ci/__tests__/SHARD-ASSIGN.test.mjs to we:scripts/ci/__tests__/shard-assign.test.mjs, preserve the bot-owned timing, and add a removal entry naming the discovered lowercase replacement. The combined validator returns 'the file is still there; remove its line' because existsInAnyCase matches the replacement. Removing the entry instead leaves the old timing unaccounted for. A legitimate case-only rename therefore cannot pass either way; a discovered replacement should allow this rename.
   - Class: live-reproduced (basis: Executed the checked-out timingFreshnessProblems implementation with the uppercase old timing, lowercase discovered replacement, and valid removal entry against the actual checkout. Directory enumeration confirmed only the lowercase basename, but validation returned the still-existing-file diagnostic.)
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
