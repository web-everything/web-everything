---
kind: story
size: 2
status: open
scope: ["we:scripts/gen-wrapper/genWrapper.mjs"]
dateOpened: "2026-12-26"
tags: []
---

# Red-team follow-ups [live-reproduced, correctness-in-normal-use] from web-everything/web-everything#8098 (head 5b8ec4a5c)

Filed mechanically by the red-team gate: the post-accept red team on web-everything/web-everything#8098 (reviewed head `5b8ec4a5cc2a539b05b9f419527f837946d33394`) found these, Claude's re-check confirmed them, and the setting `redTeam.confirmedBreaks` files their class as a follow-up card instead of blocking the PR:

1. `we:scripts/gen-wrapper/genWrapper.mjs:469` — (failing-input, degraded) A supplied minimum change cancels an omitted value's pending restoration
   - Scenario: Generate a React wrapper with public fields min and value. The element starts with min=0 and value=50; setting min clamps value upward, and setting value clamps it to min. Render successively with {min:60,value:70}, {min:60}, {min:80}, then {}. The final state is min=0,value=80 instead of min=0,value=50. The pending restoration remembers 60, but the wrapper's own min=80 assignment changes value to 80. The next render mistakes that change for an outside edit and deletes the pending restoration.
   - Class: live-reproduced (basis: Executed the generated component with persistent React hook stand-ins and observed the final value of 80 without any outside mutation. Used untyped CEM fields and Node's built-in type stripping; the unavailable TypeScript import was omitted only from the in-memory probe, and no TypeScript-dependent generator path was exercised.)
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
