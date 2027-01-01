---
kind: story
size: 2
status: open
scope: ["we:conformance-vectors/__tests__/record-list.fixture.ts"]
dateOpened: "2027-01-01"
tags: []
---

# Red-team follow-ups [live-reproduced, coverage-or-style] from web-everything/web-everything#8339 (head e6e8abb83)

Filed mechanically by the red-team gate: the post-accept red team on web-everything/web-everything#8339 (reviewed head `e6e8abb83ec377090f315b9ea0ed1c73120878b2`) found these, Claude's re-check confirmed them, and the setting `redTeam.confirmedBreaks` files their class as a follow-up card instead of blocking the PR:

1. `we:conformance-vectors/__tests__/record-list.fixture.ts:495` — (edge-case, degraded) The group model never clears an earlier hidden state
   - Scenario: Render a group with heading 'Open tasks', set-list with properties.absence={reason:'hidden'}, then set-list with properties.absence=null. The model returns headingName='Hidden' and saysHidden=true. It should restore 'Open tasks' and return false. find(Boolean) retains the first absence instead of applying successive property updates.
   - Class: live-reproduced (basis: Reproduced in Node by executing the extracted runList function with TypeScript annotations removed. This is an observed reference-model failure; no browser-runtime failure is claimed.)
   - Also class: coverage-or-style
   - Claude's re-check: demonstrated break
2. `we:conformance-vectors/__tests__/record-list.fixture.ts:609` — (edge-case, degraded) headingNameBefore returns the initial heading after multiple updates
   - Scenario: Render heading 'Open tasks', set-list heading='Late tasks', then set-list count='12'. Request headingNameBefore. The model returns 'Open tasks', while the contract requires 'Late tasks', the heading immediately before the last set-list. asFirstDrawn removes every set-list rather than stopping before the last one.
   - Class: live-reproduced (basis: Reproduced by executing the extracted runList function in Node after removing TypeScript annotations. The failure concerns the newly documented observation key.)
   - Also class: coverage-or-style
   - Claude's re-check: demonstrated break
3. `we:conformance-vectors/__tests__/record-list.fixture.ts:277` — (failing-input, degraded) Slot changes are ignored when the row contains no field
   - Scenario: Render button a in slot note and button b in slot state, with no field. Apply set with give=[{element:'a',slot:'end'}]. The new handler leaves a in note because typed.size is zero. It should move a to end, changing the displayed and keyboard order from a,b to b,a; the contract permits give for any element.
   - Class: live-reproduced (basis: Executed the extracted new set handler in Node with the specified elements and an empty field map. It returned a's original note slot. This demonstrates a reference-model failure, not a browser-runtime failure.)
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
