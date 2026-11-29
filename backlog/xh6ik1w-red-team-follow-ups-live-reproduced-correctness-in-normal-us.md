---
kind: story
size: 2
status: open
scope: ["we:skills-src/conveyor/reconcile-fix-dispatch-daemon.mjs"]
dateOpened: "2026-11-28"
tags: []
---

# Red-team follow-ups [live-reproduced, correctness-in-normal-use] from web-everything/web-everything#7649 (head 0e1e6dc74)

Filed mechanically by the red-team gate: the post-accept red team on web-everything/web-everything#7649 (reviewed head `0e1e6dc74c3722ab9973a089303491360b9aeb6f`) found these, Claude's re-check confirmed them, and the setting `redTeam.confirmedBreaks` files their class as a follow-up card instead of blocking the PR:

1. `we:skills-src/conveyor/reconcile-fix-dispatch-daemon.mjs:1288` — (edge-case, degraded) Filtering repos erases a blocked repository's budget rotation priority.
   - Scenario: Start with watched repos WE and Frontier UI, budgetRotation.fix pointing to Frontier UI, and its retained PR cursor set to 42. Block Frontier UI for one tick while WE finishes without deferring work. Because budgetRepos defaults known to the newly filtered repos, it deletes Frontier UI's parked priority. On recovery, WE runs first; if it takes 1001 ms against a 1000 ms fix budget, Frontier UI is skipped despite retaining cursor 42. Alternating blocked and recovered ticks can repeat this starvation. Preserve the original watched list as known so the parked priority survives and Frontier UI runs
   - Class: live-reproduced (basis: A read-only Node replay evaluated the unchanged production budgetRepos generator with a controlled clock. It observed rotation becoming null, cursor 42 surviving, and Frontier UI being skipped on recovery. Passing the original watched list as known preserved the rotation and visited Frontier UI first.)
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
