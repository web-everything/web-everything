---
kind: story
size: 2
status: open
scope: ["we:conformance-vectors/__tests__/arrange.fixture.ts"]
dateOpened: "2027-01-01"
tags: []
---

# Red-team follow-ups [live-reproduced, correctness-in-normal-use] from web-everything/web-everything#8342 (head 3b9912a15)

Filed mechanically by the red-team gate: the post-accept red team on web-everything/web-everything#8342 (reviewed head `3b9912a1509d2eb576c1891c5caf6fe837b940d2`) found these, Claude's re-check confirmed them, and the setting `redTeam.confirmedBreaks` files their class as a follow-up card instead of blocking the PR:

1. `we:conformance-vectors/__tests__/arrange.fixture.ts:404` — (failing-input, degraded) A permitted 1 px gap is incorrectly graded as no gap.
   - Scenario: Run gap-xs with theme gaps none=0, xs=1, sm=2, md=3, lg=4, xl=5, leaving other settings unchanged. This meets the contract's calibration requirements. The five boxes produce four equal 1 px distances, but evenness classifies them as none because near(1, 0) is true. The case expects even, so a conforming layout fails grading. Positive equal gaps should produce even, or the calibration requirements must exclude this theme.
   - Class: live-reproduced (basis: A read-only Node probe executed the checked-in evenness function with four 1 px distances and observed none. The gap-xs vector expects even; the harness explicitly permits steps growing by 1 px.)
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
