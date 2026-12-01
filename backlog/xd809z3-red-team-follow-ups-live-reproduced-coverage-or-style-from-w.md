---
kind: story
size: 2
status: open
scope: ["we:scripts/operations/free-scope-io.mjs"]
dateOpened: "2026-11-30"
tags: []
---

# Red-team follow-ups [live-reproduced, coverage-or-style] from web-everything/web-everything#7738 (head 0fa8afbfb)

Filed mechanically by the red-team gate: the post-accept red team on web-everything/web-everything#7738 (reviewed head `0fa8afbfb1e6e9971ea1efa8ea7689f110551b11`) found these, Claude's re-check confirmed them, and the setting `redTeam.confirmedBreaks` files their class as a follow-up card instead of blocking the PR:

1. `we:scripts/operations/free-scope-io.mjs:183` — (edge-case, degraded) Retained paginated paths lose their addition metadata, falsely blocking backlog scope
   - Scenario: With no local checkout, return 100 modified source files from the PR list and 3000 rows from the paginated API, including an added we:backlog/999999-new-card.md outside those first 100. The capped fallback retains all 3000 paths but copies only listed.added, discarding paged.added. Checking repo:backlog/ then reports occupied because the new card is treated as an existing-card edit. Preserve the known addition metadata so this incomplete snapshot reports unknown for the folder instead.
   - Class: live-reproduced (basis: Invoked the actual readOpenPrs and assessFreeScope functions with injected GitHub responses. Observed occupied with the card as holder; preserving its known added metadata changed the result to unknown. The unavailable, unused YAML dependency was stubbed for module loading.)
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
