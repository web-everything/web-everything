---
kind: story
size: 2
status: open
scope: ["we:conformance-vectors/__tests__/button.fixture.ts"]
dateOpened: "2026-12-26"
tags: []
---

# Red-team follow-ups [coverage-or-style] from web-everything/web-everything#8122 (head 5a9c8f285)

Filed mechanically by the red-team gate: the post-accept red team on web-everything/web-everything#8122 (reviewed head `5a9c8f285067c591c7553dada05e4703df843462`) found these, Claude's re-check confirmed them, and the setting `redTeam.confirmedBreaks` files their class as a follow-up card instead of blocking the PR:

1. `we:conformance-vectors/__tests__/button.fixture.ts` — (failing-input, degraded) The suite misses open-property writes, which its passing reference model handles incorrectly.
   - Scenario: Render with label="Filters" and controls="panel", then execute set with properties:{open:true}. A Node probe returns expandedState:false instead of true. The properties branch only reads pressed, so it writes pressed="undefined" and ignores open. On a plain button, setting properties:{open:false} even creates a pressed switch. All 29 supplied cases pass because none sets the documented open property; the new wrappers route open through that property.
   - Class: coverage-or-style (basis: Reproduced directly against the new test model and confirmed that the suite contains no open-property assignment. This establishes a conformance coverage gap and an incorrect reference model; the external Button implementation was not evaluated.)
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
