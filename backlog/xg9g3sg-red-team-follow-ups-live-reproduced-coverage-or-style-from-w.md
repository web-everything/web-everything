---
kind: story
size: 2
status: open
scope: ["we:scripts/operations/review-extra-seats.mjs"]
dateOpened: "2027-01-01"
tags: []
---

# Red-team follow-ups [live-reproduced, coverage-or-style] from web-everything/web-everything#8340 (head 365602bd4)

Filed mechanically by the red-team gate: the post-accept red team on web-everything/web-everything#8340 (reviewed head `365602bd462026d06897e4a464e8358a704b6084`) found these, Claude's re-check confirmed them, and the setting `redTeam.confirmedBreaks` files their class as a follow-up card instead of blocking the PR:

1. `we:scripts/operations/review-extra-seats.mjs:1926` — (edge-case, degraded) The replay publication guard misses speculative completion.
   - Scenario: Call finishSpeculativeRedTeam with an accepted loopPayload containing replay:true, a successful speculated pass with matching readFingerprint, no prior rows, and post omitted. It disables recording but still calls postComment and returns comment.status='posted'. The red-team-finish CLI reaches this path directly, bypassing the new guard in runRedTeam. A replay should suppress publication through both entry points.
   - Class: live-reproduced (basis: A read-only Node component probe executed the checked-out function bodies with in-memory IO and stubbed unrelated helpers for an empty successful pass. The identical replay payload produced no writes through runRedTeam but invoked postComment once through finishSpeculativeRedTeam. No real GitHub write occurred.)
   - Also class: coverage-or-style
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
