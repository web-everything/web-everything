---
kind: story
size: 2
status: open
scope: ["we:scripts/codex-direct-task.mjs"]
dateOpened: "2026-12-01"
tags: []
---

# Red-team follow-ups [live-reproduced, correctness-in-normal-use] from web-everything/web-everything#7745 (head 0913280d7)

Filed mechanically by the red-team gate: the post-accept red team on web-everything/web-everything#7745 (reviewed head `0913280d78fb4a7e714d46f38761f3a36d60c560`) found these, Claude's re-check confirmed them, and the setting `redTeam.confirmedBreaks` files their class as a follow-up card instead of blocking the PR:

1. `we:scripts/codex-direct-task.mjs:2040` — (edge-case, degraded) Foreground gates survive terminal hangup after switching to detached execution
   - Scenario: Start a foreground task with --gate=standards, then close its terminal while the gate runs. Sending SIGHUP to the foreground process group reproduces this: the wrapper terminates, but the gate survives in its detached process group. No wrapper remains to enforce its timeout or write the gate log. The previous synchronous execution path delivered SIGHUP to the gate. Forward terminal hangup to the detached gate and terminate it before exiting.
   - Class: live-reproduced (basis: A read-only subprocess probe observed the wrapper exit with SIGHUP while its detached gate remained alive. A comparison probe using the previous defaultExecFn path confirmed that the gate received the same process-group SIGHUP.)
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
