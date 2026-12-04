---
kind: story
size: 2
status: open
scope: ["we:scripts/conveyor/soak/breaks-shape.mjs"]
dateOpened: "2026-12-04"
tags: []
---

# Red-team follow-ups [live-reproduced, coverage-or-style] from web-everything/web-everything#7783 (head 85d2544ac)

Filed mechanically by the red-team gate: the post-accept red team on web-everything/web-everything#7783 (reviewed head `85d2544ace7c821df973a0bc56daff2eced8a22e`) found these, Claude's re-check confirmed them, and the setting `redTeam.confirmedBreaks` files their class as a follow-up card instead of blocking the PR:

1. `we:scripts/conveyor/soak/breaks-shape.mjs:89` — (edge-case, degraded) Valid named exports can be reported as absent
   - Scenario: Declare fixPresent as { marker: 'FIX_PRESENT' } and supply a matching module containing 'export const { FIX_PRESENT } = { FIX_PRESENT: true };'. The resolver returns false because it only recognizes identifier bindings. Likewise, 'const FIX_PRESENT = true; export { FIX_PRESENT };' returns false. These valid exports should resolve true; currently an export-preserving refactor makes the soak fail before running its scenario.
   - Class: live-reproduced (basis: Invoked the production resolver with injected candidate-file IO and the real parsers. Both sources returned false, while dynamic imports confirmed they export FIX_PRESENT. The direct declaration control returned true.)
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
