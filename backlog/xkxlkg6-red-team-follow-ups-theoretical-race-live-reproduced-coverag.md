---
kind: story
size: 2
status: open
scope: ["we:scripts/lane-pool.mjs"]
dateOpened: "2026-11-30"
tags: []
---

# Red-team follow-ups [theoretical-race, live-reproduced, coverage-or-style] from web-everything/web-everything#7705 (head 5f3586093)

Filed mechanically by the red-team gate: the post-accept red team on web-everything/web-everything#7705 (reviewed head `5f35860933d47885ac4d01a7654643a70c071af6`) found these, Claude's re-check confirmed them, and the setting `redTeam.confirmedBreaks` files their class as a follow-up card instead of blocking the PR:

1. `we:scripts/lane-pool.mjs:1251` — (edge-case, broken) Staged recloning can replace a newly acquired lane’s working tree
   - Scenario: Two auto-acquires using free-list hints encounter an unleased lane whose HEAD object is missing. Both enter the pre-claim history repair and start staging clones. B finishes first, swaps its clone, acquires the lane and writes work. A then finishes cloning, copies B’s current lease, quarantines B’s working tree and installs a clean clone beneath B’s unchanged lease. The final swap should refuse when another caller has acquired the lane during cloning.
   - Class: theoretical-race (basis: The free-list path calls requireReadableLaneHistory before claiming the lane. An in-memory probe executing the actual recloneLane function and mutex reproduced preservation of the replacement holder alongside displacement of its work into quarantine. The complete two-process CLI sequence was not reproduced.)
   - Claude's re-check: demonstrated break
2. `we:scripts/lane-pool.mjs:5957` — (failing-input, degraded) A large stored TTL crashes renew after the marker has been updated
   - Scenario: Use an existing marker with session='dispatch', holder='holder-1', acquiredAt='2026-11-30T12:00:00Z' and ttlMinutes=1000000000000, then run renew --lane=1 --session=holder-1 --json without a TTL override. Validation accepts this finite positive stored TTL and commits renewedAt, but formatting the expiry throws RangeError: Invalid time value. The command fails without JSON after applying renewal. It should validate expiry representability before mutation or successfully report the accepted renewal.
   - Class: live-reproduced (basis: Executed the actual renewLeaseMarker helper and extracted cmdRenew function with an injected in-memory filesystem. Observed RangeError: Invalid time value and confirmed renewedAt had already changed. No on-disk files were modified.)
   - Also class: coverage-or-style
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
