---
kind: story
size: 2
status: open
scope: ["we:conformance-vectors/__tests__/record-list.fixture.ts", "we:conformance-vectors/__tests__/record-table.fixture.ts"]
dateOpened: "2026-12-27"
tags: []
---

# Red-team follow-ups [coverage-or-style] from web-everything/web-everything#8124 (head ac6133c07)

Filed mechanically by the red-team gate: the post-accept red team on web-everything/web-everything#8124 (reviewed head `ac6133c0763686fb5aaef64015243867020d771b`) found these, Claude's re-check confirmed them, and the setting `redTeam.confirmedBreaks` files their class as a follow-up card instead of blocking the PR:

1. `we:conformance-vectors/__tests__/record-list.fixture.ts:91` — (failing-input, degraded) The new row element model crashes on the documented null link input.
   - Scenario: Take record-list/row/a-refused-link-does-not-come-back-in-an-element, set its render attributes to an empty object and properties to link: null, retaining its elements. Calling runVector throws TypeError reading state from null. RV-6 defines null as no link; the model should retain the page-owned element without a host-link refusal.
   - Class: coverage-or-style (basis: Reproduced with Node against the exported test fixture. This breaks the conformance model for a documented input; no Frontier UI runtime failure is established.)
   - Claude's re-check: demonstrated break
2. `we:conformance-vectors/__tests__/record-table.fixture.ts:148` — (edge-case, degraded) The new table element model crashes when a redraw removes the focused element.
   - Scenario: Take record-table/element/a-redraw-keeps-the-focus-and-what-was-typed and remove f2 from the final set step's elements list, leaving the preceding focus and type steps unchanged. Calling runVector throws TypeError reading places from undefined. The harness defines set.elements as all placements anew, so omission is valid. With no remaining control on that record, RV-16 requires focusOn to become part instead of throwing.
   - Class: coverage-or-style (basis: Reproduced with Node against the exported test fixture. The model assumes every focused element survives a redraw, leaving removal behavior untestable through this path; no production runtime failure is established.)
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
