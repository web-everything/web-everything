---
kind: story
size: 2
status: open
scope: ["we:conformance-vectors/__tests__/record-treemap.fixture.ts"]
dateOpened: "2027-01-01"
tags: []
---

# Red-team follow-ups [live-reproduced, coverage-or-style] from web-everything/web-everything#8309 (head 70a9a066c)

Filed mechanically by the red-team gate: the post-accept red team on web-everything/web-everything#8309 (reviewed head `70a9a066c8364ee3056fd968d3c66bdbab94f2e8`) found these, Claude's re-check confirmed them, and the setting `redTeam.confirmedBreaks` files their class as a follow-up card instead of blocking the PR:

1. `we:conformance-vectors/__tests__/record-treemap.fixture.ts:1074` — (edge-case, degraded) sumUnit reports a visible unit when sum-hidden hides the sum.
   - Scenario: Render keys ['a','b'], labels ['A','B'], values [9,7], with unit='h' and sum-hidden present. The model reports sumSeen=null but sumUnit=true. The harness defines sumUnit as whether the visible sum has its unit, so it should return false when that sum is hidden. The observation ignores the visibility flag already computed by sumNow.
   - Class: live-reproduced (basis: A read-only Node probe evaluated the checked-out sumNow function and sumUnit expression for this input state. It returned sumSeen=null, internalUnit=false, and sumUnit=true. This reproduces a conformance-model defect; no production runtime was exercised.)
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
