---
kind: story
size: 2
status: open
scope: ["we:conformance-vectors/record-chart-harness-contract.md"]
dateOpened: "2027-01-01"
tags: []
---

# Red-team follow-ups [correctness-in-normal-use] from web-everything/web-everything#8351 (head 9a62dd2b5)

Filed mechanically by the red-team gate: the post-accept red team on web-everything/web-everything#8351 (reviewed head `9a62dd2b513aed0e06651a4c2d4e7e0189660cd6`) found these, Claude's re-check confirmed them, and the setting `redTeam.confirmedBreaks` files their class as a follow-up card instead of blocking the PR:

1. `we:conformance-vectors/record-chart-harness-contract.md:95` — (failing-input, degraded) Height normalization rejects a correct responsive line chart with fixed drawing margins.
   - Scenario: Run a-line-is-drawn-from-zero with its existing values [100,null,110,105], then [0,null,110,105]. Draw the points directly in a single SVG whose height changes from 100 to 150 CSS pixels, retaining 30-pixel top and bottom margins. Both drawings correctly use one zero-based scale. The revised formula divides by the SVG heights rather than the usable scale heights of 40 and 90 pixels, returning [0.94,null,1,0.97] instead of [0.91,null,1,0.95]. The errors exceed both stated tolerances, so a conforming chart fails. The observation should account for the actual drawing area, including fixed margins
   - Class: correctness-in-normal-use (basis: A read-only Node arithmetic probe reproduced the contract's failing result using the exact case values and coordinates of a zero-based chart. Fixed pixel margins are ordinary SVG layout; neither RC-3 nor the harness forbids them, and the revised contract explicitly permits height changes. No browser implementation was exercised.)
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
