---
kind: story
size: 2
status: open
scope: ["we:src/plateau/types/capacity/views.ts"]
dateOpened: "2027-01-01"
tags: []
---

# Red-team follow-ups [correctness-in-normal-use] from plateauapp/plateau-app#429 (head df2b6077d)

Filed mechanically by the red-team gate: the post-accept red team on plateauapp/plateau-app#429 (reviewed head `df2b6077dc9fa1d71d292fb667a2729e595d917d`) found these, Claude's re-check confirmed them, and the setting `redTeam.confirmedBreaks` files their class as a follow-up card instead of blocking the PR:

1. `we:src/plateau/types/capacity/views.ts:352` — (failing-input, degraded) Mixed history labels time exactly at a limit as time over it.
   - Scenario: Use a written policy with maximum 10 that is not in force, and readings of 10 at 12:00, 12 at 12:05, and 9 at 12:10. Render Machines at 12:10 and open the history times. Both five-minute intervals are labelled 'Over limit', and the row says 'Over limit 10 min'. It should distinguish five minutes at the limit from five minutes over it. top(r) checks every interval, so one over-limit interval changes all labels and the aggregate duration.
   - Class: correctness-in-normal-use (basis: readingsOf creates separate history intervals for equality and over-limit values. The changed history renderer uses the row-wide top(r) for every interval when the policy is not in force. An in-memory probe of that expression confirmed the incorrect labels; this requires only ordinary changing measurements.)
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
