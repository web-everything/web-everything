---
kind: story
size: 2
status: open
scope: ["we:scripts/conveyor/standing-ruling-io.mjs"]
dateOpened: "2026-12-11"
tags: []
---

# Red-team follow-ups [correctness-in-normal-use] from web-everything/web-everything#7816 (head 877cbb6b7)

Filed mechanically by the red-team gate: the post-accept red team on web-everything/web-everything#7816 (reviewed head `877cbb6b7e5de8cd3422030f69a31f216021e378`) found these, Claude's re-check confirmed them, and the setting `redTeam.confirmedBreaks` files their class as a follow-up card instead of blocking the PR:

1. `we:scripts/conveyor/standing-ruling-io.mjs:151` — (failing-input, degraded) Activity pagination uses unsupported page numbers instead of cursors
   - Scenario: Create a branch before comment time C, then push 100 times after C. The needed pre-C entry is result 101. GitHub's activity endpoint uses cursor pagination, documented at https://docs.github.com/en/rest/repos/repos#list-repository-activities. The reader requests page=2 without advancing a cursor. In a cursor-based transport replay, this repeats the first 100 entries and returns 'activity is not newest first'. Supplying the actual second batch returns the correct head. Follow the pagination Link cursor so this 101-entry history succeeds within the advertised three-request bound.
   - Class: correctness-in-normal-use (basis: An in-memory execution of the unchanged function reproduced the failure with a continuous 101-entry history and a transport implementing documented cursor semantics. No concurrency or attacker is required; live GitHub behavior was not probed.)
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
