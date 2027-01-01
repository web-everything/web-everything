---
kind: story
size: 2
status: open
scope: ["we:conformance-vectors/__tests__/record-plan.fixture.ts"]
dateOpened: "2026-12-31"
tags: []
---

# Red-team follow-ups [live-reproduced, coverage-or-style] from web-everything/web-everything#8280 (head 4afcb5b1c)

Filed mechanically by the red-team gate: the post-accept red team on web-everything/web-everything#8280 (reviewed head `4afcb5b1c6c82bdd2b46144006f9afa888e50705`) found these, Claude's re-check confirmed them, and the setting `redTeam.confirmedBreaks` files their class as a follow-up card instead of blocking the PR:

1. `we:conformance-vectors/__tests__/record-plan.fixture.ts:808` — (edge-case, degraded) The legend still gains its heading groups when a closed child is opened.
   - Scenario: Render an in-window parent with its own Judge action of PT0M and a closed child with a Write action of PT1H; register both kinds. The model returns legendKinds=['Write'] but legendGroups=0. Press the parent's disclosure button: legendKinds remains ['Write'], but legendGroups becomes 2. The new contract requires the closed child's legend entry and its groups to exist before opening, so opening does not enlarge the legend. Group presence still uses visible pieces2 while legend entries now use everyKept.
   - Class: live-reproduced (basis: Executed the fixture's extracted piece and legend calculations in memory, removing TypeScript annotations. Observed group counts changing from 0 to 2 with identical legendKinds. This reproduces an inconsistency in the conformance model; no browser implementation was tested.)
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
