---
kind: story
size: 2
status: open
scope: ["we:src/_data/blocks/transient-component.json"]
dateOpened: "2027-01-02"
tags: []
---

# Red-team follow-ups [correctness-in-normal-use, coverage-or-style] from web-everything/web-everything#8379 (head 9181e970c)

Filed mechanically by the red-team gate: the post-accept red team on web-everything/web-everything#8379 (reviewed head `9181e970cb6b758fbc82319ef83a275f60a6115e`) found these, Claude's re-check confirmed them, and the setting `redTeam.confirmedBreaks` files their class as a follow-up card instead of blocking the PR:

1. `we:src/_data/blocks/transient-component.json:6` — (failing-input, degraded) The level enum excludes documented inputs that clamp to heading level 6.
   - Scenario: Supply &lt;auto-heading level="7"&gt;Title&lt;/auto-heading&gt;. The documented API clamps explicit levels to 6; the example in we:src/_includes/block-descriptions/transient-component.njk also resolves this input to h6. The new literal union excludes '7', so type-aware consumers reject this supported input. Preserve numeric inputs alongside 'auto' rather than restricting inputs to the possible output levels.
   - Class: correctness-in-normal-use (basis: A read-only Node probe confirmed that the emitted CEM excludes '7' while its description explicitly promises maximum-level clamping. The published resolveTag example uses Math.min(Number(explicit), 6). The failure concerns the machine-readable contract consumed by validation and typing tools.)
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
