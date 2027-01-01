---
kind: story
size: 2
status: open
scope: ["we:src/_includes/block-descriptions/record-plan.njk"]
dateOpened: "2026-12-31"
tags: []
---

# Red-team follow-ups [correctness-in-normal-use, coverage-or-style] from web-everything/web-everything#8275 (head 146e8ee95)

Filed mechanically by the red-team gate: the post-accept red team on web-everything/web-everything#8275 (reviewed head `146e8ee95f48319a4845b1a500385046758be5bf`) found these, Claude's re-check confirmed them, and the setting `redTeam.confirmedBreaks` files their class as a follow-up card instead of blocking the PR:

1. `we:src/_includes/block-descriptions/record-plan.njk:39` — (edge-case, degraded) Action-bar width requirements cannot hold for many kinds
   - Scenario: Render a plan at width 320 with labels=['Build'], 200 distinct kinds k0 through k199 with readable labels, and one PT1M action of each kind in that step. PL-17 requires 200 pieces of at least 2 CSS pixels each, requiring 400 pixels inside a track no wider than 320. Equal proportional pieces would be only 1.6 pixels wide. Every implementation must therefore violate the minimum width, containment, or PL-9's prohibition on horizontal overflow. The contract needs a defined fallback or input limit for this case.
   - Class: correctness-in-normal-use (basis: This is a deterministic contradiction for a finite input permitted by PL-15, which imposes no kind-count limit. A dependency-free arithmetic probe confirmed that the required minimum width is 400 pixels against at most 320 available. No runtime renderer was exercised.)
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
