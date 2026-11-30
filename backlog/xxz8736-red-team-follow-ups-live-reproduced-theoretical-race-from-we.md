---
kind: story
size: 2
status: open
scope: ["we:scripts/lib/wedge-producer.mjs"]
dateOpened: "2026-11-30"
tags: []
---

# Red-team follow-ups [live-reproduced, theoretical-race] from web-everything/web-everything#7665 (head 7c997646a)

Filed mechanically by the red-team gate: the post-accept red team on web-everything/web-everything#7665 (reviewed head `7c997646a0555cc16e04ce785a1e01674434352e`) found these, Claude's re-check confirmed them, and the setting `redTeam.confirmedBreaks` files their class as a follow-up card instead of blocking the PR:

1. `we:scripts/lib/wedge-producer.mjs:175` — (edge-case, degraded) Recovery dispatch lease loss is published as a complete tick
   - Scenario: During a recovery-only tick, let the recovery dispatch throw 'dispatch lease lost'. runRedTeamOnSkip catches it and stores the failure in redTeamOnSkip.rows/notStarted, leaving the ordinary failed array empty. stage() checks only that ordinary array, so commit() publishes a complete tick with eligible=1, started=0 and refused.other=1. The iteration should consume a sequence gap without adding a complete tick, matching ordinary dispatch lease-loss handling.
   - Class: live-reproduced (basis: A read-only Node probe using the actual producer, an in-memory filesystem, and the production recovery result shape reproduced the complete tick. Source inspection confirmed recovery failures remain outside the checked failed array. The full daemon probe could not run because markdown-it is absent.)
   - Also class: theoretical-race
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
