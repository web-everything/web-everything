---
kind: story
size: 2
status: open
scope: ["we:scripts/operations/review-job.mjs"]
dateOpened: "2026-11-30"
tags: []
---

# Red-team follow-ups [correctness-in-normal-use] from web-everything/web-everything#7696 (head bced4818c)

Filed mechanically by the red-team gate: the post-accept red team on web-everything/web-everything#7696 (reviewed head `bced4818c2f0142480deadc3912ca374d987e597`) found these, Claude's re-check confirmed them, and the setting `redTeam.confirmedBreaks` files their class as a follow-up card instead of blocking the PR:

1. `we:scripts/operations/review-job.mjs:1348` — (edge-case, degraded) Historical formal reviews incorrectly prevent cleared-head carry
   - Scenario: Take an otherwise eligible carry with both flags on, equal patch IDs and clearance dated November 6. Include a formal COMMENTED review from November 1, or a November 1 CHANGES_REQUESTED followed by the same reviewer's November 2 APPROVED. Calling laterReviewHold(reviews) without the acceptance timestamp treats either history as holding and falls back to normal review. Passing the November 6 acceptance timestamp returns false for both. The carry should proceed when historical reviews no longer hold, preserving the shared reader's timestamp and latest-review semantics.
   - Class: correctness-in-normal-use (basis: Executed the exact carryClearedHead and laterReviewHold function bodies in memory, with other eligibility guards stubbed to valid inputs. Empty reviews produced carried; both historical review inputs produced normal-review fallback. The shared timestamp-aware guard returned false for both. Full-module execution was unavailable because markdown-it is missing.)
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
