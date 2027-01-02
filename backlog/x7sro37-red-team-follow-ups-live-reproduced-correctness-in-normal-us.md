---
kind: story
size: 2
status: open
scope: ["we:tools/live-adapters/adapters/backlog.mjs"]
dateOpened: "2027-01-02"
tags: []
---

# Red-team follow-ups [live-reproduced, correctness-in-normal-use] from plateauapp/plateau-app#460 (head f196aaed3)

Filed mechanically by the red-team gate: the post-accept red team on plateauapp/plateau-app#460 (reviewed head `f196aaed3f76a4e5b473a60ad38af03a4613c4b9`) found these, Claude's re-check confirmed them, and the setting `redTeam.confirmedBreaks` files their class as a follow-up card instead of blocking the PR:

1. `we:tools/live-adapters/adapters/backlog.mjs:251` — (edge-case, degraded) Normalize the backlog folder before matching changed files
   - Scenario: Set options.folder to './backlog'. An active we:backlog/1-parcel.md with no recent start/open date was changed by a merge today. Git returns 'we:backlog/1-parcel.md', which fails the './backlog/' prefix check, so the adapter incorrectly emits x-still: true and reports no change for 14 days. The same input with options.folder='backlog' correctly leaves x-still unset. Both folder spellings should recognize the recent change.
   - Class: live-reproduced (basis: A read-only Node probe reproduced the differing adapter outputs with identical file and merge fixtures, changing only the folder spelling. A read-only git ls-tree command also confirmed that './backlog/' is accepted and returns canonical paths beginning 'backlog/'.)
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
