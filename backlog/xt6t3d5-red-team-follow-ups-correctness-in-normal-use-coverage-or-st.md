---
kind: story
size: 2
status: open
scope: ["we:src/_data/blocks/checkbox.json", "we:conformance-vectors/__tests__/segmented-control.fixture.ts"]
dateOpened: "2026-12-27"
tags: []
---

# Red-team follow-ups [correctness-in-normal-use, coverage-or-style] from web-everything/web-everything#8126 (head a7beee18a)

Filed mechanically by the red-team gate: the post-accept red team on web-everything/web-everything#8126 (reviewed head `a7beee18a767818fbe7844b5546f65ca29f28051`) found these, Claude's re-check confirmed them, and the setting `redTeam.confirmedBreaks` files their class as a follow-up card instead of blocking the PR:

1. `we:src/_data/blocks/checkbox.json:183` — (failing-input, degraded) The checkbox group's change event loses its CustomEvent type in the manifest.
   - Scenario: Generate a React wrapper for CheckboxGroupElement and access event.detail.values in onChange. The new declaration assigns class Event to both checkbox and group changes, producing an Event callback type without detail. The group event should be declared separately as CustomEvent so consumers can access the documented payload.
   - Class: correctness-in-normal-use (basis: The manifest probe confirmed CheckboxGroupElement.change has type Event despite documenting CustomEvent.detail.values. The wrapper emitter directly uses that manifest type for callback parameters; compiler execution was unavailable.)
   - Claude's re-check: demonstrated break
2. `we:conformance-vectors/__tests__/segmented-control.fixture.ts:183` — (edge-case, degraded) The segmented-control model chooses and submits disabled options through page assignments.
   - Scenario: Use the a-disabled-one-is-passed-over setup: list selected, grid disabled, map enabled. Set the value property to grid, or change the value attribute to grid. Both probes returned chosen=['grid'], sent={view:['grid']} and stops=['grid']. SG-5 says disabled options are never chosen; list should remain selected and grid should remain outside the tab order. All 29 existing vectors pass this model because none exercises these assignments.
   - Class: coverage-or-style (basis: Reproduced directly against the new model. This establishes a conformance-suite blind spot and incorrect reference-model behavior; no production runtime failure is claimed.)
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
