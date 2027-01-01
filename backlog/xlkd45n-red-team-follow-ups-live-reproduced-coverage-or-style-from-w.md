---
kind: story
size: 2
status: open
scope: ["we:conformance-vectors/__tests__/record-treemap.fixture.ts"]
dateOpened: "2027-01-01"
tags: []
---

# Red-team follow-ups [live-reproduced, coverage-or-style] from web-everything/web-everything#8322 (head eb0207099)

Filed mechanically by the red-team gate: the post-accept red team on web-everything/web-everything#8322 (reviewed head `eb0207099ced92c47aa72262b250c012d2bed7fb`) found these, Claude's re-check confirmed them, and the setting `redTeam.confirmedBreaks` files their class as a follow-up card instead of blocking the PR:

1. `we:conformance-vectors/__tests__/record-treemap.fixture.ts:755` — (edge-case, degraded) Opened “other” loses partial coverage on the open record’s own amount
   - Scenario: Take the new opened-other case with values [2,9,7,5,3,1], add coverage[0] = {used:1,of:2,missing:1} and sum-hidden="", then press other. Its boxes are [3,4,0,5], totaling 11. The changed reducer uses the own-box item, whose partial flag is hardcoded false, and returns no visible sum and no qualification. RM-3 and RM-13 require a visible sum of 11 with “at least”, also conveyed to assistive technology. Preserve the own amount’s coverage metadata without counting its descendants again.
   - Class: live-reproduced (basis: A read-only Node probe evaluated the fixture’s read, view and sumNow source functions with TypeScript annotations removed and number-formatting stubs. The tree correctly reported partial:true, but the opened-other sum returned seen:null, told:"11", seenWords:[] and toldWords:[]. This reproduces a conformance-model defect; no browser implementation was exercised.)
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
