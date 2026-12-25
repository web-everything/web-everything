---
kind: story
size: 2
status: open
scope: ["we:conformance-vectors/__tests__/record-chart.fixture.ts"]
dateOpened: "2026-12-25"
tags: []
---

# Red-team follow-ups [live-reproduced, coverage-or-style] from web-everything/web-everything#8006 (head f3ac9e34a)

Filed mechanically by the red-team gate: the post-accept red team on web-everything/web-everything#8006 (reviewed head `f3ac9e34a7dbe5b827eaf04259abeb25972a7d83`) found these, Claude's re-check confirmed them, and the setting `redTeam.confirmedBreaks` files their class as a follow-up card instead of blocking the PR:

1. `we:conformance-vectors/__tests__/record-chart.fixture.ts:393` — (edge-case, degraded) All-zero charts incorrectly fail longerSaid in the revised model.
   - Scenario: Clone a-record-too-short-for-its-marks, replace values with [\[0,0],[0,0],[0,0]\], and call runVector. It returns longerSaid:false despite empty marks and drawnLonger:[]. The zero longest total makes due NaN, so the comparison fails. The harness contract requires true when no stack is longer; the previous calculation returned true.
   - Class: live-reproduced (basis: Reproduced with Node against the checked-out TypeScript model. This establishes a test-model regression, not a component-runtime failure.)
   - Also class: coverage-or-style
   - Claude's re-check: demonstrated break
2. `we:conformance-vectors/__tests__/record-chart.fixture.ts:122` — (failing-input, degraded) The new unsplit whyNot calculation labels every null value hidden.
   - Scenario: Clone a-hidden-item-hides-a-readable-value and change Wednesday's value to null, retaining its absences entry [{reason:'unknown'}]. runVector returns whyNot:['hidden','hidden']. It should return ['hidden','none']: Tuesday is hidden, while Wednesday's non-hidden absence list is ignored under the newly documented list-as-none rule. The calculation derives every reason solely from whether the rendered value is null.
   - Class: live-reproduced (basis: Reproduced with Node using an in-memory variant of the newly added vector. The observed failure is confined to the conformance logic model.)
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
