---
kind: story
size: 2
status: open
scope: ["we:scripts/operations/fix-run.mjs"]
dateOpened: "2026-12-29"
tags: []
---

# Red-team follow-ups [correctness-in-normal-use] from web-everything/web-everything#8155 (head 2e60c7c03)

Filed mechanically by the red-team gate: the post-accept red team on web-everything/web-everything#8155 (reviewed head `2e60c7c0372f10577f319a416e44181aadfee903`) found these, Claude's re-check confirmed them, and the setting `redTeam.confirmedBreaks` files their class as a follow-up card instead of blocking the PR:

1. `we:scripts/operations/fix-run.mjs:1517` — (edge-case, degraded) Automatic base merges incorrectly consume an advisory repair attempt.
   - Scenario: Launch without --merge-onto on a review:human, advisory:changes PR whose live mergeable value is CONFLICTING. The launcher automatically selects and merges the base, but the new debt records merge:false because it checks launch.mergeOnto instead of the effective mergeOnto. After a successful push, it posts an advisory repair mark even if the worker only resolved the merge. With advisoryFixCap=1, a subsequent changes verdict exhausts the cap before an advisory repair is attempted. Automatic base merges should receive the same accounting exclusion as explicitly requested base merges.
   - Class: correctness-in-normal-use (basis: The existing automatic merge backstop supplies this input without concurrency or malformed data. An isolated probe executing the actual new debt constructor and markAdvisoryRepair branch produced merge:false and posted a charge. Full-module execution was blocked by missing dependencies.)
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
