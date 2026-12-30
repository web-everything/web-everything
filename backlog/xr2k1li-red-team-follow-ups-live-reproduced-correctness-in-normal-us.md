---
kind: story
size: 2
status: open
scope: ["we:scripts/operations/review-loop-cli.mjs"]
dateOpened: "2026-12-30"
tags: []
---

# Red-team follow-ups [live-reproduced, correctness-in-normal-use] from web-everything/web-everything#8202 (head 115c3abef)

Filed mechanically by the red-team gate: the post-accept red team on web-everything/web-everything#8202 (reviewed head `115c3abef1a478e291b97a1f31590d85e4bf9e8d`) found these, Claude's re-check confirmed them, and the setting `redTeam.confirmedBreaks` files their class as a follow-up card instead of blocking the PR:

1. `we:scripts/operations/review-loop-cli.mjs:556` — (edge-case, degraded) An older dead-job receipt hides a valid receipt for the live replacement job.
   - Scenario: Run o1 queues job 2001, saves its receipt, and fails to publish acceptance. Job 2001 dies. Run o2 queues replacement job 2002 for the same head and findings, saves its receipt, and also fails to publish acceptance. While job 2002 remains alive and holds the claim, start o3 with o1 listed before o2. receiptFor selects o1's receipt; standsIn rejects it without checking o2's valid receipt. The review incorrectly parks with 'another start is filing this card'. It should recognize the receipt matching the live claim holder and continue.
   - Class: live-reproduced (basis: Read-only isolated execution of the checked-out filing and receipt helpers with the real memory outbox reproduced the refusal. Reversing only the stored receipt order succeeded with pid:2002. A separate planner probe confirmed that this configuration produces the part requiring that check. Full CLI execution was unavailable because dependencies are absent.)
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
