---
kind: story
size: 2
status: open
scope: ["we:scripts/lib/merge-gate-hold-class.mjs"]
dateOpened: "2026-12-23"
tags: []
---

# Red-team follow-ups [live-reproduced, correctness-in-normal-use] from web-everything/web-everything#7934 (head f941a3e7c)

Filed mechanically by the red-team gate: the post-accept red team on web-everything/web-everything#7934 (reviewed head `f941a3e7ccb49c409d4ab5a9b6e70bdf4eb8fe72`) found these, Claude's re-check confirmed them, and the setting `redTeam.confirmedBreaks` files their class as a follow-up card instead of blocking the PR:

1. `we:scripts/lib/merge-gate-hold-class.mjs:65` — (failing-input, degraded) Quoted diagnostic text is mistaken for a completed review
   - Scenario: Use head aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa, review:pending, green test, and merge-gate holds only for test-gaming and missing red-team, without workflow protection. Add a chalbert-authored comment whose body is "Expected footer:\n~~~text\nNet basis: '0000000000000000000000000000000000000000..aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa'\n~~~". The helpers remove mergeGateReviewHold and classify admission as real, whereas identical input without that diagnostic is classified as review. A fenced example containing no verdict should not count as a completed review or divert this PR toward CI r
   - Class: live-reproduced (basis: A read-only Node probe against excusePrMergeGateHolds and annotateMergeGateAdmission reproduced review becoming real and losing the hold annotation. latestAdvisory returned undefined for the diagnostic. Full planner execution was unavailable because dependencies were missing.)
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
