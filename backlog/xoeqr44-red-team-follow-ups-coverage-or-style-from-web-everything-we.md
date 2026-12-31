---
kind: story
size: 2
status: open
scope: ["we:conformance-vectors/__tests__/app-shell.fixture.ts", "we:conformance-vectors/app-shell-harness-contract.md"]
dateOpened: "2026-12-30"
tags: []
---

# Red-team follow-ups [coverage-or-style] from web-everything/web-everything#8233 (head 58065a930)

Filed mechanically by the red-team gate: the post-accept red team on web-everything/web-everything#8233 (reviewed head `58065a9306029a437dd0fd433d61557bea7a1338`) found these, Claude's re-check confirmed them, and the setting `redTeam.confirmedBreaks` files their class as a follow-up card instead of blocking the PR:

1. `we:conformance-vectors/__tests__/app-shell.fixture.ts:457` — (edge-case, degraded) Breakpoint attribute changes bypass drawer and focus transitions
   - Scenario: Render at width 400, press menu, then change narrow-below to 300. The model becomes wide but retains the open drawer, removes the menu button and returns navAt=null. AS-3 requires navigation beside the content when wide. Conversely, focusing nav-link at width 900 and changing narrow-below to 1000 leaves focus in the now-hidden navigation instead of transferring it to menu. Existing attribute-change cases miss both failures.
   - Class: coverage-or-style (basis: Read-only Node probes executed the checked-in change branch and navigation observation logic and reproduced these states. This finding concerns the reference model and missing conformance cases; no runtime implementation failure is claimed.)
   - Claude's re-check: demonstrated break
2. `we:conformance-vectors/app-shell-harness-contract.md:532` — (edge-case, degraded) Drawer checks are delegated to rules and cases that do not exist
   - Scenario: Open the navigation drawer and press Tab beyond its last focusable control. A candidate that allows focus to escape can pass this suite: no case tabs through an open drawer. The contract excludes the remaining DW-1 through DW-5 behavior as covered by the drawer's own cases, but this checkout has no drawer vector suite, and the drawer description defines none of those rule anchors. The inherited focus-containment requirement therefore has no asserted coverage here or in the claimed delegation.
   - Class: coverage-or-style (basis: Inspected all new vector sequences and verified that we:drawer.vectors.ts and the five referenced drawer rule anchors are absent. This establishes a conformance coverage gap, not a demonstrated production escape.)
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
