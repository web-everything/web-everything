---
kind: story
size: 2
status: open
scope: ["we:src/_data/blocks/view-switcher.json"]
dateOpened: "2027-01-01"
tags: []
---

# Red-team follow-ups [correctness-in-normal-use] from web-everything/web-everything#8366 (head 4e84b9497)

Filed mechanically by the red-team gate: the post-accept red team on web-everything/web-everything#8366 (reviewed head `4e84b949753903609b26a700997d8c28b79c91c5`) found these, Claude's re-check confirmed them, and the setting `redTeam.confirmedBreaks` files their class as a follow-up card instead of blocking the PR:

1. `we:src/_data/blocks/view-switcher.json:43` — (failing-input, degraded) Two Arrange examples supply unsupported length values.
   - Scenario: Render view-switcher/in-a-narrow-column with side-width='14rem', or card/three-suppliers with min-cell='14rem'. Arrange accepts only xs, sm, md, lg or xl; rule LA-3 makes these unknown values fall back to md. The authored sizing is therefore ignored. Both examples should supply supported named steps.
   - Class: correctness-in-normal-use (basis: An in-memory comparison against the attribute contracts identified both invalid values, while the PR's faults function accepted both examples. The fallback follows the documented Arrange rules; browser rendering was not tested.)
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
