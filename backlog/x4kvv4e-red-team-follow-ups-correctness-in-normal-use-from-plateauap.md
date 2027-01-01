---
kind: story
size: 2
status: open
scope: ["we:src/plateau/data/data.css"]
dateOpened: "2027-01-01"
tags: []
---

# Red-team follow-ups [correctness-in-normal-use] from plateauapp/plateau-app#442 (head 1ee1a6ed1)

Filed mechanically by the red-team gate: the post-accept red team on plateauapp/plateau-app#442 (reviewed head `1ee1a6ed10ba956360bca53dadda9dc7bf16ec43`) found these, Claude's re-check confirmed them, and the setting `redTeam.confirmedBreaks` files their class as a follow-up card instead of blocking the PR:

1. `we:src/plateau/data/data.css:162` — (failing-input, cosmetic) Linked partial figures lose their small-mark and no-wrap styling
   - Scenario: Render Sessions → Right now with a partial snapshot containing two working sessions. tiles creates the “at least” mark directly inside .pl-num, but openTiles calls openName, which wraps the figure's children in an anchor. The resulting .pl-num &gt; a &gt; small structure matches neither new direct-child selector. The mark loses its specified 13px/400 styling, and the figure loses white-space: nowrap. Both treatments should remain effective when the figure is linked.
   - Class: correctness-in-normal-use (basis: Deterministic source trace through rightNow, openTiles and openName: ordinary nonzero counts receive the anchor wrapper. No concurrency or attacker assumptions. Browser rendering was not run.)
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
