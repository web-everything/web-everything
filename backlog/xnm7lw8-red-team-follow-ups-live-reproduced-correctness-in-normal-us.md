---
kind: story
size: 2
status: open
scope: ["we:scripts/gen-wrapper/genWrapper.mjs"]
dateOpened: "2026-12-26"
tags: []
---

# Red-team follow-ups [live-reproduced, correctness-in-normal-use] from web-everything/web-everything#8073 (head 11365b4d5)

Filed mechanically by the red-team gate: the post-accept red team on web-everything/web-everything#8073 (reviewed head `11365b4d565caa9b0af5f988c49234dafc04ae11`) found these, Claude's re-check confirmed them, and the setting `redTeam.confirmedBreaks` files their class as a follow-up card instead of blocking the PR:

1. `we:scripts/gen-wrapper/genWrapper.mjs:404` — (edge-case, degraded) Two restoration passes cannot restore a chain of three dependent properties.
   - Scenario: Generate a React wrapper with numeric fields ordered ceiling, max, value. Initialize all three to 5. Let the ceiling setter clamp max and value, the max setter clamp itself to ceiling and clamp value, and the value setter clamp itself to max. Render with all three props set to 0, then render with no props. Restoration runs in reverse order twice and finishes with ceiling=5, max=5, value=0, rather than restoring all three to 5. Subsequent empty renders leave value at 0 because the properties have already been removed from the tracking set.
   - Class: live-reproduced (basis: Executed the generated React component and its effects in memory using Node's TypeScript stripping and hook stand-ins. Observed the final state 5,5,0 after prop removal and again after another empty render. The failure occurs entirely within the generated restoration logic.)
   - Also class: correctness-in-normal-use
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
