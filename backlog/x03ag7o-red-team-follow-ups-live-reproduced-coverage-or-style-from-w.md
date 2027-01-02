---
kind: story
size: 2
status: open
scope: ["we:conformance-vectors/arrange.vectors.ts"]
dateOpened: "2027-01-01"
tags: []
---

# Red-team follow-ups [live-reproduced, coverage-or-style] from web-everything/web-everything#8365 (head 25706c4e2)

Filed mechanically by the red-team gate: the post-accept red team on web-everything/web-everything#8365 (reviewed head `25706c4e29ae70d2a7cfe003b09334469e2c576d`) found these, Claude's re-check confirmed them, and the setting `redTeam.confirmedBreaks` files their class as a follow-up card instead of blocking the PR:

1. `we:conformance-vectors/arrange.vectors.ts:402` — (edge-case, degraded) Room-dependent thresholds can falsely fail a conforming switcher.
   - Scenario: Run switcher-threshold-md with the fixture's usual theme except thresholds: below room width 600, xs/sm/md/lg/xl are 200/240/280/320/360; from width 600, they are 700/740/780/820/860. These satisfy the documented bounds, ordering and distinguishability requirements. During the 60–1600 sweep, a correct switcher changes below→beside at 280, back below at 600, then beside at 780. Its forms result is therefore ['below','beside','below','beside'], which fails the hardcoded ['below','beside'] expectation even though besideFromThreshold is true. The case should accept transitions consistent with each
   - Class: live-reproduced (basis: Executed the fixture logic in memory after stripping TypeScript-only syntax, using the case's child dimensions and all four observation keys. With no injected fault, only forms differed from the checked-in expectation; atTheEdge, oneWidthAlways and besideFromThreshold matched.)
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
