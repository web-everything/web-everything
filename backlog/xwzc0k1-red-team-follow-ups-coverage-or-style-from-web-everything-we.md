---
kind: story
size: 2
status: open
scope: ["we:conformance-vectors/__tests__/input-family.fixture.ts"]
dateOpened: "2026-12-30"
tags: []
---

# Red-team follow-ups [coverage-or-style] from web-everything/web-everything#8231 (head 29b23fe76)

Filed mechanically by the red-team gate: the post-accept red team on web-everything/web-everything#8231 (reviewed head `29b23fe76c8c80b1e8e5d45596987ac85fdb53fa`) found these, Claude's re-check confirmed them, and the setting `redTeam.confirmedBreaks` files their class as a follow-up card instead of blocking the PR:

1. `we:conformance-vectors/__tests__/input-family.fixture.ts:253` — (edge-case, degraded) The new date validator rejects valid years 0001–0099.
   - Scenario: Render a date-field with value='0001-01-01'. Date.UTC interprets year 1 as 1901, so the new round-trip check rejects the value and the model clears it and warns. The valid date should remain '0001-01-01' without a warning. The same problem affects datetime-field values in these years.
   - Class: coverage-or-style (basis: A read-only Node probe of the added helpers reproduced '0001-01-01' becoming '1901-01-01' and wellFormed returning false. This finding concerns the test model; no production implementation was exercised.)
   - Claude's re-check: demonstrated break
2. `we:conformance-vectors/__tests__/input-family.fixture.ts:453` — (edge-case, degraded) The touched observation loses mutations that restore an option's original state.
   - Scenario: Render the fruit select, mark it, turnOffOwn('Banana'), then turnOnOwn('Banana'). The model returns touched=[] because the final snapshot matches the marked snapshot and the option retains its identity. The contract requires touched=['b']: Banana changed twice since mark, even though its final state is unchanged.
   - Class: coverage-or-style (basis: A read-only Node probe of the added snapshot comparison returned ['b'] after disabling and [] after re-enabling. Inspection confirms draw retains the option identity across these steps. This affects the test oracle; existing vectors do not exercise the reversal sequence.)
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
