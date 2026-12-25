---
kind: story
size: 2
status: open
scope: ["we:conformance-vectors/__tests__/record-chart.fixture.ts"]
dateOpened: "2026-12-25"
tags: []
---

# Red-team follow-ups [live-reproduced, coverage-or-style] from web-everything/web-everything#8006 (head 3cb1d6ee5)

Filed mechanically by the red-team gate: the post-accept red team on web-everything/web-everything#8006 (reviewed head `3cb1d6ee5a55ff13c21758c8d84c7e5b6b017262`) found these, Claude's re-check confirmed them, and the setting `redTeam.confirmedBreaks` files their class as a follow-up card instead of blocking the PR:

1. `we:conformance-vectors/__tests__/record-chart.fixture.ts:393` — (edge-case, degraded) The new longerSaid predicate incorrectly fails an all-zero chart.
   - Scenario: Call runVector with form='columns', two partLabels, and values=[\[0,0],[0,0],[0,0]\], observing longerSaid. It returns false although there are no marks or longer stacks, so the contract requires true. longest is zero, making due NaN; the new comparison consequently fails.
   - Class: live-reproduced (basis: Reproduced directly through the exported fixture using Node with an isolated longerSaid expectation. This is a test-model defect; no production renderer was exercised.)
   - Also class: coverage-or-style
   - Claude's re-check: demonstrated break
2. `we:conformance-vectors/__tests__/record-chart.fixture.ts:122` — (edge-case, degraded) The new unsplit whyNot observation labels ordinary missing values as hidden.
   - Scenario: Call runVector with form='bars', partLabels=[], values=[8,null,6], and absences=[null,[{reason:'unknown'}],null]. It returns whyNot=['hidden']. Under the newly documented rule, a list without a hidden item counts as no absence entry, so the null value should return whyNot=['none']. The implementation assigns hidden to every null row without checking its cause.
   - Class: live-reproduced (basis: Reproduced directly through the exported fixture using Node. The rows observation was correct while whyNot failed an isolated expectation. This affects the reference test model, not an exercised production renderer.)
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
