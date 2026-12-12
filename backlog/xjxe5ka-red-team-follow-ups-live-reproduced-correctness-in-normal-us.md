---
kind: story
size: 2
status: open
scope: ["we:scripts/operations/mq-requeue-timed-out-io.mjs"]
dateOpened: "2026-12-11"
tags: []
---

# Red-team follow-ups [live-reproduced, correctness-in-normal-use] from web-everything/web-everything#7821 (head d5cd8ec88)

Filed mechanically by the red-team gate: the post-accept red team on web-everything/web-everything#7821 (reviewed head `d5cd8ec88cec6357d259e2569cd48a4d1a5e2b96`) found these, Claude's re-check confirmed them, and the setting `redTeam.confirmedBreaks` files their class as a follow-up card instead of blocking the PR:

1. `we:scripts/operations/mq-requeue-timed-out-io.mjs:201` — (failing-input, degraded) Mixed-case operator login passes planning but cannot be applied
   - Scenario: Run an otherwise eligible requeue with --actor=Chalbert and credential login chalbert. The reader stores actor as Chalbert, while planMqRequeue normalizes it to chalbert and passes every gate. The sink then rejects its own process-local plan with 'saved plans are not applied; re-run the command', before confirmation. Store and compare the same normalized login so an accepted actor can proceed.
   - Class: live-reproduced (basis: A read-only Node probe executed the source-extracted reader, pure planner and sink with injected passing IO. Lowercase chalbert passed all gates and reached confirmation; Chalbert passed all gates but failed the saved-plan comparison. Full module execution was unavailable because markdown-it is missing from this checkout.)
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
