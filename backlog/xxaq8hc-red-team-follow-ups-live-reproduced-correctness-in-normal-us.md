---
kind: story
size: 2
status: open
scope: ["we:scripts/conveyor/planner-fact-cache.mjs"]
dateOpened: "2026-12-18"
tags: []
---

# Red-team follow-ups [live-reproduced, correctness-in-normal-use] from web-everything/web-everything#7874 (head 488f0ce9c)

Filed mechanically by the red-team gate: the post-accept red team on web-everything/web-everything#7874 (reviewed head `488f0ce9ca07d002a57d0283720f1f610053c5e1`) found these, Claude's re-check confirmed them, and the setting `redTeam.confirmedBreaks` files their class as a follow-up card instead of blocking the PR:

1. `we:scripts/conveyor/planner-fact-cache.mjs:91` — (edge-case, degraded) Expired rows trigger capacity eviction and permanently invalidate clean shadow evidence
   - Scenario: Fill the default 2,000-entry cache, advance time by the daemon TTL of 1,560,000 ms, then readThroughShadow a new PR before looking up the expired entries. store counts the expired rows toward capacity and calls removeForCapacity, setting capacityComplete=false. A read-only probe reproduced a previously met promotion rule becoming unmet; saveSnapshot retained just the new row, but the false flag persisted across restart. Expired entries should be pruned before enforcing capacity so ordinary TTL expiry does not permanently invalidate the observation run.
   - Class: live-reproduced (basis: Reproduced against the actual module using an injected clock and in-memory snapshot IO, with the production TTL and default capacity. No files were written.)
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
