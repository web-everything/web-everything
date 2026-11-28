---
kind: story
size: 2
status: open
scope: ["we:scripts/operations/fix-run.mjs"]
dateOpened: "2026-11-28"
tags: []
---

# Red-team follow-ups [correctness-in-normal-use] from web-everything/web-everything#7567 (head 0a8c8734b)

Filed mechanically by the red-team gate: the post-accept red team on web-everything/web-everything#7567 (reviewed head `0a8c8734b3a7e8d6d310d09dc564dcb1f4451a32`) found these, Claude's re-check confirmed them, and the setting `redTeam.confirmedBreaks` files their class as a follow-up card instead of blocking the PR:

1. `we:scripts/operations/fix-run.mjs:1278` — (failing-input, degraded) Ordinary multiline fixer summaries prevent trailer emission
   - Scenario: An authorized fixer exits without changes and returns finalMessage equal to 'Already repaired.\nTests pass.' The launcher passes that raw message as reason, but buildNoCodeOwedStandDown rejects newline characters. It emits no trailer and requests operator inspection despite valid head, cleanliness, claim and authorization evidence. Normalize and bound the summary before passing it to the strict record builder.
   - Class: correctness-in-normal-use (basis: Executing the production emitter and record builder with valid state produced emitted:false and zero writes for this multiline summary; the otherwise identical single-line summary produced emitted:true and one write. The launcher assigns finalMessage directly to reason before this call.)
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
