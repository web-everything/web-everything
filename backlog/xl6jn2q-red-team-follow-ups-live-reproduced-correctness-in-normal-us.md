---
kind: story
size: 2
status: open
scope: ["we:scripts/operations/fix-run.mjs"]
dateOpened: "2026-12-29"
tags: []
---

# Red-team follow-ups [live-reproduced, correctness-in-normal-use] from web-everything/web-everything#8176 (head 84bba8e84)

Filed mechanically by the red-team gate: the post-accept red team on web-everything/web-everything#8176 (reviewed head `84bba8e848b41c01ccb5ff898aa3830b272a4d16`) found these, Claude's re-check confirmed them, and the setting `redTeam.confirmedBreaks` files their class as a follow-up card instead of blocking the PR:

1. `we:scripts/operations/fix-run.mjs:1202` — (failing-input, degraded) Operator-authored machine notes incorrectly trigger another repair.
   - Scenario: A repair re-arms successfully using the operator's GitHub credentials, then its completion read fails, leaving a pending record with rearmed=true. Retry fix-begin with only the generated re-arm comment newer than the push. The broad operator-comment check returns newJob=true, so payment clears the debt but fix-begin retains the claim and proceeds with another repair. A machine hand-back comment should not count as a fresh operator request.
   - Class: live-reproduced (basis: An isolated execution of the unchanged payment functions with a modern request snapshot and the producer's re-arm comment format returned paid=true,newJob=true for author chalbert. Changing only the comment author to web-everything returned newJob=false. GitHub/store I/O was mocked; no files were written.)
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
