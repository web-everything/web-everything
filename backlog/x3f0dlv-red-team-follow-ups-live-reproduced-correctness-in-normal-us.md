---
kind: story
size: 2
status: open
scope: ["we:src/plateau/data/format.ts"]
dateOpened: "2026-12-31"
tags: []
---

# Red-team follow-ups [live-reproduced, correctness-in-normal-use] from plateauapp/plateau-app#399 (head 87c576f46)

Filed mechanically by the red-team gate: the post-accept red team on plateauapp/plateau-app#399 (reviewed head `87c576f467458de46fba84c6c62a9777f64cdb72`) found these, Claude's re-check confirmed them, and the setting `redTeam.confirmedBreaks` files their class as a follow-up card instead of blocking the PR:

1. `we:src/plateau/data/format.ts:295` — (edge-case, degraded) DST changes at :45 make the hourly chart hide recent stops
   - Scenario: Set TZ=Pacific/Chatham, readAt=2027-09-25T14:05:00Z, and include a stopped refusal at 2027-09-25T14:01:00Z. These are local 03:50 and 03:46, just after DST jumps from 02:45 to 03:45. hourStart(readAt) returns local 04:00, in the future. Repeatedly applying hourStart(start-1) returns that same value, so the chart constructs 24 identical boundaries, filters out the refusal, and reports no stops. The bucket should start at the 03:45 transition, earlier boundaries should decrease, and the recent refusal should remain visible.
   - Class: live-reproduced (basis: Read-only Node probes executed the changed hourStart calculation and chart boundary construction under Pacific/Chatham. They produced one unique boundary and excluded the recent event; the previous calculation retained it. The exclusion also reproduced at later reading times after 04:00.)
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
