---
kind: story
size: 2
status: open
scope: ["we:scripts/conveyor/standing-ruling-mark.mjs"]
dateOpened: "2026-12-12"
tags: []
---

# Red-team follow-ups [live-reproduced, correctness-in-normal-use] from web-everything/web-everything#7826 (head 401ed9dc8)

Filed mechanically by the red-team gate: the post-accept red team on web-everything/web-everything#7826 (reviewed head `401ed9dc8f8ab017a846c29f0cb030755d8ba588`) found these, Claude's re-check confirmed them, and the setting `redTeam.confirmedBreaks` files their class as a follow-up card instead of blocking the PR:

1. `we:scripts/conveyor/standing-ruling-mark.mjs:45` — (edge-case, degraded) CRLF line endings cause valid preview delegations to be discarded
   - Scenario: Supply an otherwise valid, open, unedited operator-authored preview issue with CRLF separators in its body. verifyPreviewDelegation returns ok:false with 'preview body missing, oversized or unmarked', and pickPreviewDelegation returns null. The identical body using LF passes. Normalize CRLF before checking and parsing, as verifyExitContinueRuling already does, so equivalent issue bodies retain their delegation.
   - Class: live-reproduced (basis: Direct Node assertions against the checked-out module confirmed LF preview acceptance, CRLF preview rejection, and CRLF exit-continue acceptance. No files were written.)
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
