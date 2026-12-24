---
kind: story
size: 2
status: open
scope: ["we:tools/org-database/store.mjs"]
dateOpened: "2026-12-24"
tags: []
---

# Red-team follow-ups [live-reproduced, coverage-or-style] from plateauapp/plateau-app#315 (head fc3543f35)

Filed mechanically by the red-team gate: the post-accept red team on plateauapp/plateau-app#315 (reviewed head `fc3543f3584e61089f319ae3389127d2ce102daa`) found these, Claude's re-check confirmed them, and the setting `redTeam.confirmedBreaks` files their class as a follow-up card instead of blocking the PR:

1. `we:tools/org-database/store.mjs:147` — (edge-case, degraded) An empty-list change does not create an absent optional layer list
   - Scenario: Import a valid document whose organisation layer is {kind:'organisation',settings:[]}, then insert a change at /layers/organisation/principles with value '[]'. SQLite accepts it and history reports the change, but readDocument still returns a layer without a principles property. The list path should establish principles:[], consistent with the documented list-presence semantics and handling of top-level lists.
   - Class: live-reproduced (basis: An in-memory probe using the real migration and exported readDocument/history functions confirmed that history contains the accepted empty-list change while Object.hasOwn(layer,'principles') remains false.)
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
