---
kind: story
size: 2
status: open
scope: ["we:conformance-vectors/__tests__/record-chart.fixture.ts"]
dateOpened: "2026-12-25"
tags: []
---

# Red-team follow-ups [live-reproduced, coverage-or-style] from web-everything/web-everything#8002 (head 3e5f65b98)

Filed mechanically by the red-team gate: the post-accept red team on web-everything/web-everything#8002 (reviewed head `3e5f65b989a14a53db335531ccec01a862b1e0a9`) found these, Claude's re-check confirmed them, and the setting `redTeam.confirmedBreaks` files their class as a follow-up card instead of blocking the PR:

1. `we:conformance-vectors/__tests__/record-chart.fixture.ts:112` — (edge-case, degraded) The unsplit model renders host wording for a hidden value.
   - Scenario: Call runVector with form 'line', labels ['Mon'], partLabels ['Passed'], values [null], absences [{hidden:true}], texts ['777'], and expect.nowhere ['777']. It returns rows [\['Mon','777']\] and nowhere []. It should return rows [\['Mon',null]\] and nowhere ['777']. The new text handling bypasses the computed hidden flag for scalar values; 'parts' behaves identically.
   - Class: live-reproduced (basis: Reproduced by executing the checked-out runVector with Node. This demonstrates incorrect conformance-model output, not a production component disclosure.)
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
