---
kind: story
size: 2
status: open
scope: ["we:scripts/lib/verdict-ledger.mjs"]
dateOpened: "2026-12-22"
tags: []
---

# Red-team follow-ups [live-reproduced, attacker-same-user] from web-everything/web-everything#7914 (head 35f9dbad0)

Filed mechanically by the red-team gate: the post-accept red team on web-everything/web-everything#7914 (reviewed head `35f9dbad041da6a64b79ca3207c006e58254cea5`) found these, Claude's re-check confirmed them, and the setting `redTeam.confirmedBreaks` files their class as a follow-up card instead of blocking the PR:

1. `we:scripts/lib/verdict-ledger.mjs:925` — (edge-case, degraded) Malformed event types crash the proof reader instead of being ignored.
   - Scenario: Insert the JSON object {"type":"constructor"} before a valid sanctioned verdict/approval pair, then call clearHumanProofHeads with repo "o/n" and pr 1. It throws TypeError: spec is not iterable because validateLedgerEvent resolves an inherited EVENT_PAYLOAD property. The invalid row should be skipped and the valid pair's head returned, as the new reader's contract promises.
   - Class: live-reproduced (basis: A read-only Node probe executed the checked-out ledger implementation. The valid pair returned its head; inserting the malformed row caused the exception. Unused review-escalation imports were stubbed solely to bypass missing dependencies; validation and proof-reader code were unchanged.)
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
