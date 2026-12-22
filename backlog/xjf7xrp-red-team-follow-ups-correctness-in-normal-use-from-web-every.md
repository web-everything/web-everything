---
kind: story
size: 2
status: open
scope: ["we:scripts/conveyor/review-referral-hold.mjs"]
dateOpened: "2026-12-22"
tags: []
---

# Red-team follow-ups [correctness-in-normal-use] from web-everything/web-everything#7924 (head 564de6d0a)

Filed mechanically by the red-team gate: the post-accept red team on web-everything/web-everything#7924 (reviewed head `564de6d0a2ec0d5cf600c4202f0db055b6e460be`) found these, Claude's re-check confirmed them, and the setting `redTeam.confirmedBreaks` files their class as a follow-up card instead of blocking the PR:

1. `we:scripts/conveyor/review-referral-hold.mjs:104` — (edge-case, degraded) A timeout in the final seat still discards completed answers on the next dispatch.
   - Scenario: On an unchanged head with no new comments, let every earlier seat finish and only the final declared seat time out. Earlier answers are already committed in findings, so prefilledSeats is empty. The new eligibility condition rejects this run, and the next dispatch starts a full panel, repeating completed seats. It should retain the committed answers and retry only the missing seat within the resume budget. This also affects sequential execution after any earlier seat has finished.
   - Class: correctness-in-normal-use (basis: A read-only Node probe generated a valid last-seat pending record through the real operation engine, with two committed seat answers. Executing the unchanged evidence and selection functions produced seatResumeReady false and selectedRun null. No malformed state or concurrency is required.)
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
