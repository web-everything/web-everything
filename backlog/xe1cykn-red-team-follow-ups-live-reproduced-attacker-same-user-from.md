---
kind: story
size: 2
status: open
scope: ["we:scripts/lib/red-team-gate.mjs"]
dateOpened: "2026-12-30"
tags: []
---

# Red-team follow-ups [live-reproduced, attacker-same-user] from web-everything/web-everything#8208 (head 39de09c18)

Filed mechanically by the red-team gate: the post-accept red team on web-everything/web-everything#8208 (reviewed head `39de09c186e00f929db23bd25b5bba3de3ad949a`) found these, Claude's re-check confirmed them, and the setting `redTeam.confirmedBreaks` files their class as a follow-up card instead of blocking the PR:

1. `we:scripts/lib/red-team-gate.mjs:87` — (failing-input, degraded) Unknown Also class values pass the complete-comment check and disappear from security history
   - Scenario: Take a canonical comment containing one refuted finding and insert ' - Also class: security' between its Class and Security lines. Both isWriterRedTeamComment and isWholeRedTeamComment return true, but parseRedTeamComment drops the unknown class and hadSecurityFinding returns false. The renderer cannot emit this class because validAlsoClasses filters it out. This malformed security-bearing history can therefore satisfy the history prerequisite for a no-way-in skip. The complete-comment check should reject it and the history should remain uncertain.
   - Class: live-reproduced (basis: Executed the checked-out pure validation, parsing, and history functions in memory. Observed writer=true, whole=true, parsed alsoClasses=[], and hadSecurityFinding=false for the modified comment.)
   - Also class: attacker-same-user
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
