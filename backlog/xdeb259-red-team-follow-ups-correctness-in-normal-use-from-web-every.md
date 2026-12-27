---
kind: story
size: 2
status: open
scope: ["we:scripts/operations/review-loop-cli.mjs"]
dateOpened: "2026-12-27"
tags: []
---

# Red-team follow-ups [correctness-in-normal-use] from web-everything/web-everything#8148 (head 95c8eac3b)

Filed mechanically by the red-team gate: the post-accept red team on web-everything/web-everything#8148 (reviewed head `95c8eac3b07bf446aac9df67e8958e9df773e79f`) found these, Claude's re-check confirmed them, and the setting `redTeam.confirmedBreaks` files their class as a follow-up card instead of blocking the PR:

1. `we:scripts/operations/review-loop-cli.mjs:1116` — (failing-input, degraded) A queued follow-up filing can fail without triggering the learnings fallback
   - Scenario: Accept a review with followUps while the lane pool remains exhausted through the landing worker's acquisition timeout. The production fileItem returns code 0 with queued:true immediately after spawning that worker, so this branch reports the card as filed and discards its handle. The worker subsequently fails at acquire before creating any card. No retractTo is supplied, and appendLearning runs only for an immediate filing refusal or exception, so the findings never reach either the backlog or the promised learnings fallback. Preserve the queued filing's identity and route its eventual failure
   - Class: correctness-in-normal-use (basis: Source tracing establishes the ordinary failure path: fileItemForPreventionViaLandingJob returns success on spawn; landPreventionCard returns failure when acquisition times out; its CLI only posts a retraction when retract metadata exists. The new caller neither supplies that metadata nor retains the queued receipt. End-to-end execution was blocked by missing local dependencies.)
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
