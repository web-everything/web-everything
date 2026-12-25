---
kind: story
size: 2
status: open
scope: ["we:src/plateau/types/capacity/views.ts"]
dateOpened: "2026-12-24"
tags: []
---

# Red-team follow-ups [correctness-in-normal-use] from plateauapp/plateau-app#330 (head f1bf90a16)

Filed mechanically by the red-team gate: the post-accept red team on plateauapp/plateau-app#330 (reviewed head `f1bf90a1694d6f5d9da478683510c33aeec89d4a`) found these, Claude's re-check confirmed them, and the setting `redTeam.confirmedBreaks` files their class as a follow-up card instead of blocking the PR:

1. `we:src/plateau/types/capacity/views.ts:209` — (edge-case, degraded) The longest-limit sentence can misdate a stretch across daylight saving time.
   - Scenario: In America/Toronto, use readAt=2027-03-15T04:30:00Z and a single at-limit stretch from 2027-03-14T04:30:00Z to 2027-03-14T05:30:00Z. The stretch starts within the last 24 hours, at March 13 23:30 locally, while readAt is March 15 00:30. The phone sentence says 'from 23:30 the day before', incorrectly placing it on March 14. It should identify March 13 explicitly or say two days before.
   - Class: correctness-in-normal-use (basis: The new formatter labels every different calendar date 'the day before'. A read-only Node probe confirmed that Toronto's spring clock change lets this 24-hour window span two calendar dates backward and produces the incorrect label.)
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
