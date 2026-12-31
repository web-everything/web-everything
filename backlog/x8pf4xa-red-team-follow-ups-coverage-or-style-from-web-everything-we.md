---
kind: story
size: 2
status: open
scope: ["we:conformance-vectors/__tests__/app-shell.fixture.ts"]
dateOpened: "2026-12-30"
tags: []
---

# Red-team follow-ups [coverage-or-style] from web-everything/web-everything#8233 (head 009ed322c)

Filed mechanically by the red-team gate: the post-accept red team on web-everything/web-everything#8233 (reviewed head `009ed322c70566553992566a427b9419c607fe16`) found these, Claude's re-check confirmed them, and the setting `redTeam.confirmedBreaks` files their class as a follow-up card instead of blocking the PR:

1. `we:conformance-vectors/__tests__/app-shell.fixture.ts:313` — (edge-case, degraded) The model forgets warnings when invalid attributes are corrected.
   - Scenario: Render with nav-place="top", read warned, then change nav-place to "side". The model returns readings containing warned=true but final warned=false. The harness contract defines warned as whether a warning occurred since construction, so it must remain true. No shipped case covers this correction sequence.
   - Class: coverage-or-style (basis: Reproduced using the new logic fixture in memory. This demonstrates an oracle and coverage defect; no browser implementation failure is claimed.)
   - Claude's re-check: demonstrated break
2. `we:conformance-vectors/__tests__/app-shell.fixture.ts:457` — (edge-case, degraded) Changing the breakpoint bypasses the model's drawer cleanup.
   - Scenario: Render at width 900 with narrow-below="1000", press menu, then remove narrow-below. The layout becomes wide under the default breakpoint, but the model returns menu=null, an open drawer, navAt=null and pageScrolls=false. It should close the drawer, restore page scrolling and show the side navigation. The existing breakpoint-removal case never opens the drawer, so it misses this sequence.
   - Class: coverage-or-style (basis: Reproduced using supported steps against the new logic fixture. Attribute changes only remeasure the header and bypass the transition handling used by resize; this is model and coverage evidence, not a reproduced browser runtime defect.)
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
