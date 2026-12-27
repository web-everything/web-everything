---
kind: story
size: 2
status: open
scope: ["we:conformance-vectors/__tests__/input-family.fixture.ts"]
dateOpened: "2026-12-27"
tags: []
---

# Red-team follow-ups [live-reproduced, coverage-or-style] from web-everything/web-everything#8130 (head 77b6e187b)

Filed mechanically by the red-team gate: the post-accept red team on web-everything/web-everything#8130 (reviewed head `77b6e187bcb2d8b11072b4165bd866f3305f97ce`) found these, Claude's re-check confirmed them, and the setting `redTeam.confirmedBreaks` files their class as a follow-up card instead of blocking the PR:

1. `we:conformance-vectors/__tests__/input-family.fixture.ts:54` — (edge-case, degraded) Very small finite steps throw in the revised number-field model.
   - Scenario: Call runVector with a number-field render using value '0', min '0', and step equal to '0.' + '0'.repeat(100) + '1', followed by pressing 'more'. The revised decimals function returns 101, so stepBy calls toFixed(101) and throws RangeError. It should return value 1e-101 and its decimal text without throwing.
   - Class: live-reproduced (basis: Reproduced by directly executing runVector with Node. The step is positive and finite. This affects the test model; no production runtime failure is claimed.)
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
