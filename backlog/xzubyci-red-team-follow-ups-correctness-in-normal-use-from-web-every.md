---
kind: story
size: 2
status: open
scope: ["we:scripts/conveyor/soak/breaks-shape.mjs"]
dateOpened: "2026-12-04"
tags: []
---

# Red-team follow-ups [correctness-in-normal-use] from web-everything/web-everything#7783 (head 8ff5b40d2)

Filed mechanically by the red-team gate: the post-accept red team on web-everything/web-everything#7783 (reviewed head `8ff5b40d21fc7d6e31a117217528f559a062037d`) found these, Claude's re-check confirmed them, and the setting `redTeam.confirmedBreaks` files their class as a follow-up card instead of blocking the PR:

1. `we:scripts/conveyor/soak/breaks-shape.mjs:71` — (failing-input, degraded) Valid marker names ending in $ are interpreted as regular expressions
   - Scenario: Declare fixPresent: { marker: 'FIX$' } with a tracked we:fix.mjs containing export const FIX$ = true;. Validation accepts this valid JavaScript identifier, but git grep interprets the trailing $ as an end-of-line anchor and misses the declaration. resolveFixPresent returns false, causing defineBreakTest to fail despite present evidence and passing behavior. Search the marker literally, such as with git grep -F.
   - Class: correctness-in-normal-use (basis: Confirmed identifier validation and JavaScript parsing accept FIX$. A real Git probe missed an existing literal value$ with the current search options and found it when -F was added. Full harness tests were unavailable because checkout dependencies are absent.)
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
