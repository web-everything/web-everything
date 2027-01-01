---
kind: story
size: 2
status: open
scope: ["we:scripts/conveyor/await-verify-pass.mjs"]
dateOpened: "2026-12-31"
tags: []
---

# Red-team follow-ups [correctness-in-normal-use] from web-everything/web-everything#8282 (head 04a62c016)

Filed mechanically by the red-team gate: the post-accept red team on web-everything/web-everything#8282 (reviewed head `04a62c0162c641926cb8a9ca11fb91584b29e1d1`) found these, Claude's re-check confirmed them, and the setting `redTeam.confirmedBreaks` files their class as a follow-up card instead of blocking the PR:

1. `we:scripts/conveyor/await-verify-pass.mjs:1228` — (edge-case, degraded) Retiring a retry-refreshed wait leaves its lane copy active
   - Scenario: Start with a saved fix wait for a request that is not ours and an infrastructure-failure marker. The first pass schedules an infra retry, refreshing requestedAt only in the shared store. When that retry becomes due, the ownership guard clears the shared record, but clearLaneRecordIf compares its refreshed requestedAt against the original lane copy and leaves that copy behind. The liveness resolver still reports awaiting-verify, retaining reaper and idle-claim exemptions until expiry. Cleanup should remove the original lane copy while preserving a genuinely newer re-mark.
   - Class: correctness-in-normal-use (basis: This requires ordinary retry scheduling, without concurrent writers. Executing the shipped cleanup function body with in-memory ports left the retry-refreshed record's lane copy intact; an unchanged-timestamp control was removed. The actual makeAwaitingVerifyResolver returned awaiting:true for the leftover copy.)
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
