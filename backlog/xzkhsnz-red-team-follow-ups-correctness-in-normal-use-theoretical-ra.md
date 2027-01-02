---
kind: story
size: 2
status: open
scope: ["we:.github/workflows/ci.yml"]
dateOpened: "2027-01-02"
tags: []
---

# Red-team follow-ups [correctness-in-normal-use, theoretical-race] from plateauapp/plateau-app#463 (head c0a69966a)

Filed mechanically by the red-team gate: the post-accept red team on plateauapp/plateau-app#463 (reviewed head `c0a69966a016a0574f1aefa2d05d33562ea4f2ec`) found these, Claude's re-check confirmed them, and the setting `redTeam.confirmedBreaks` files their class as a follow-up card instead of blocking the PR:

1. `we:.github/workflows/ci.yml:61` — (edge-case, degraded) A daily dispatch on another branch cancels main’s daily run
   - Scenario: While main’s scheduled CI is running, manually dispatch this workflow on a feature branch containing this change with daily=true. Both runs enter ci-daily, so cancel-in-progress cancels main’s run. The replacement checks out the feature branch, leaving main’s daily verification incomplete. Previously, that branch’s manual dispatch had its own concurrency group. Reject daily dispatches outside main or isolate their concurrency groups so they cannot replace main’s daily run.
   - Class: correctness-in-normal-use (basis: GitHub permits workflow_dispatch on a selected branch. A read-only expression probe confirmed that schedule on refs/heads/main and workflow_dispatch with daily=true on refs/heads/feature both resolve to ci-daily. Cancellation follows from cancel-in-progress=true; the checkout has no ref override or main-only guard. GitHub-side cancellation was not executed.)
   - Also class: theoretical-race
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
