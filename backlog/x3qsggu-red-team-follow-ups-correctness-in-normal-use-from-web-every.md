---
kind: story
size: 2
status: open
scope: ["we:scripts/conveyor/soak/breaks-shape.mjs"]
dateOpened: "2026-12-04"
tags: []
---

# Red-team follow-ups [correctness-in-normal-use] from web-everything/web-everything#7783 (head ccf9232a4)

Filed mechanically by the red-team gate: the post-accept red team on web-everything/web-everything#7783 (reviewed head `ccf9232a476be7f1724aaa4bad305367ae9cd39d`) found these, Claude's re-check confirmed them, and the setting `redTeam.confirmedBreaks` files their class as a follow-up card instead of blocking the PR:

1. `we:scripts/conveyor/soak/breaks-shape.mjs:73` — (failing-input, degraded) Valid marker names ending in $ are searched as regular expressions
   - Scenario: Declare fixPresent: { marker: 'FIX_PRESENT$' } with a tracked we:fix.mjs containing 'export const FIX_PRESENT$ = true;'. Validation accepts this valid JavaScript identifier, but git grep interprets the trailing $ as an end-of-line anchor and misses the declaration. resolveFixPresent returns false, so defineBreakTest fails before running the scenario. The exported marker should resolve as present; search marker names literally.
   - Class: correctness-in-normal-use (basis: The validator explicitly permits trailing dollar signs. A read-only probe confirmed that the example module exports successfully and that the regular-expression word search misses its declaration while a fixed-string search finds it. Full resolver execution was unavailable because dependencies are not installed.)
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
