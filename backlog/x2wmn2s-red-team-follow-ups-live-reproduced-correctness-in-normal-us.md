---
kind: story
size: 2
status: open
scope: ["we:conformance-vectors/__tests__/record-chart.fixture.ts"]
dateOpened: "2027-01-01"
tags: []
---

# Red-team follow-ups [live-reproduced, correctness-in-normal-use] from web-everything/web-everything#8354 (head 89af59a02)

Filed mechanically by the red-team gate: the post-accept red team on web-everything/web-everything#8354 (reviewed head `89af59a02d8ae51a664618053031b6753f2d5239`) found these, Claude's re-check confirmed them, and the setting `redTeam.confirmedBreaks` files their class as a follow-up card instead of blocking the PR:

1. `we:conformance-vectors/__tests__/record-chart.fixture.ts:182` — (failing-input, degraded) Zero top padding makes a valid proportional-margin chart fail the zero-scale check.
   - Scenario: Run a-line-is-drawn-from-zero with proportional bottom padding of 40% and no top padding. Before set, plot height is 100, highest point is 0, and zero is 60; afterwards, plot height is 150, highest point remains 0, and zero is 90. Calling zeroBelow(0, 0, 90, 100, 150) returns 40 because the fixed-margin branch wins, although the actual original zero distance is 60. Applying the documented tolerances yields heightsBefore of [0.86, null, 1, 0.95], failing the expected [0.91, null, 1, 0.95]. The previous proportional calculation passes this valid drawing. Zero top padding satisfies both margin hy
   - Class: live-reproduced (basis: Executed the zeroBelow function body extracted from the checked-out fixture with these coordinates, then verified the resulting shares and tolerance calculation. RC-3 requires a shared scale from zero and does not require symmetric padding.)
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
