---
kind: story
size: 2
status: open
scope: ["we:conformance-vectors/record-chart-harness-contract.md"]
dateOpened: "2026-12-25"
tags: []
---

# Red-team follow-ups [live-reproduced, coverage-or-style] from web-everything/web-everything#7991 (head cd2063593)

Filed mechanically by the red-team gate: the post-accept red team on web-everything/web-everything#7991 (reviewed head `cd2063593c97d6b974ca481db523cb9149ffa0d2`) found these, Claude's re-check confirmed them, and the setting `redTeam.confirmedBreaks` files their class as a follow-up card instead of blocking the PR:

1. `we:conformance-vectors/record-chart-harness-contract.md:49` — (edge-case, degraded) The harness rejects a notice required by RC-16 when stack extension is at most one pixel.
   - Scenario: Run a-record-too-short-for-its-marks with its existing values [\[500,500],[1,1],[400,100]\] and a 1750 CSS-pixel plot, which the harness permits. Tuesday's proportional length is 3.5 pixels, but its two marks must each occupy 2 pixels. RC-16 requires the chart to announce this extension. However, longerSaid requires extensions greater than one pixel and forbids notices for other records, so it rejects the required Tuesday notice. The harness should accept that notice.
   - Class: live-reproduced (basis: Executed runVector for the shipped vector with drawing.plot=1750. It returned drawnLonger=["Tue"] and longerSaid=false against expected true. This reproduces the contradiction in the supplied logic model; no browser implementation was exercised.)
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
