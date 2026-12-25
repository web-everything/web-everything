---
kind: story
size: 2
status: open
scope: ["we:conformance-vectors/detail-panel-harness-contract.md"]
dateOpened: "2026-12-25"
tags: []
---

# Red-team follow-ups [coverage-or-style] from web-everything/web-everything#7999 (head 4b4d03b3b)

Filed mechanically by the red-team gate: the post-accept red team on web-everything/web-everything#7999 (reviewed head `4b4d03b3be9029680899bae5ffedb4ca10559bc7`) found these, Claude's re-check confirmed them, and the setting `redTeam.confirmedBreaks` files their class as a follow-up card instead of blocking the PR:

1. `we:conformance-vectors/detail-panel-harness-contract.md:205` — (failing-input, degraded) A drawer beside the list passes the case intended to reject it when its backdrop still dims the list.
   - Scenario: Run forms/coverage-and-sheet-height/drawer-over-the-list-from-the-side at width 900 with the list occupying x=0..500, the drawer x=500..900, and a dimming backdrop over the list. The panel never overlaps the list, but the defined observations return listCovered=true, behindDimmed=true and atSide=true, passing every assertion. This is the explicitly named faulty sample 'the drawer stands beside the list' and should fail. Measure the drawer's own overlap separately from its backdrop; the fixture currently hides this gap by hardcoding listCovered=false for drawerBeside.
   - Class: coverage-or-style (basis: A read-only Node geometry probe against the shipped vector reproduced the false pass. A separate fixture probe returned listCovered=false despite retaining behindDimmed=true. This establishes an observation-contract coverage defect; no browser implementation was exercised.)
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
