---
kind: story
size: 2
status: open
scope: ["we:scripts/gen-cem.mjs"]
dateOpened: "2026-12-26"
tags: []
---

# Red-team follow-ups [live-reproduced, coverage-or-style] from web-everything/web-everything#8111 (head 91db9f891)

Filed mechanically by the red-team gate: the post-accept red team on web-everything/web-everything#8111 (reviewed head `91db9f8919948c501fd0b09ddcd193f1e157ba98`) found these, Claude's re-check confirmed them, and the setting `redTeam.confirmedBreaks` files their class as a follow-up card instead of blocking the PR:

1. `we:scripts/gen-cem.mjs:251` — (edge-case, degraded) Moving an element declaration leaves its original export pointing at the wrong module.
   - Scenario: Call cemModules with id='pair', name='Pair', implementedBy='we:pkg/pair.ts', exports=['PairBehavior','PanelElement'], and tagName=[{tag:'x-panel',class:'PanelElement',implementedBy:'we:pkg/panel.ts'}]. PanelElement is declared in we:pkg/panel.ts, but its export from we:pkg/pair.ts still references a declaration in we:pkg/pair.ts, where none exists. Consumers following that export cannot resolve the element metadata. The export should reference PanelElement in we:pkg/panel.ts.
   - Class: live-reproduced (basis: Observed by evaluating the generator source in a read-only Node VM, with the unrelated component-token dependency stubbed because esbuild is unavailable. The generated export reference has no matching declaration. This exercises the newly supported separate-module element combined with a barrel re-export; the current master-detail entry does not exercise that combination.)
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
