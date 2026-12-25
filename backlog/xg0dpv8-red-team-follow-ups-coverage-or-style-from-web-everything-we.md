---
kind: story
size: 2
status: open
scope: ["we:conformance-vectors/__tests__/meter-limit.fixture.ts"]
dateOpened: "2026-12-24"
tags: []
---

# Red-team follow-ups [coverage-or-style] from web-everything/web-everything#7982 (head 9ec03efd5)

Filed mechanically by the red-team gate: the post-accept red team on web-everything/web-everything#7982 (reviewed head `9ec03efd5719302a56c60efd99fd87def4a84995`) found these, Claude's re-check confirmed them, and the setting `redTeam.confirmedBreaks` files their class as a follow-up card instead of blocking the PR:

1. `we:conformance-vectors/__tests__/meter-limit.fixture.ts:113` — (failing-input, degraded) The new model draws a limit line for an unreadable reading.
   - Scenario: Take floor-is-drawn-and-said and change value to "full" or "Infinity". Executing observe returns meters=1, limitAt=0.3 and missing=null. MT-5 and MT-8 require no meter, no limit line and an unreadable indication. hasBar checks that the parsed value is non-null but never checks finiteness; none of the 44 new cases exercises this combination.
   - Class: coverage-or-style (basis: Direct Node probes reproduced the incorrect model output, including a failing assertion against the required result. The defect is confined to the new test fixture and its missing conformance case; this PR introduces no runtime implementation.)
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
