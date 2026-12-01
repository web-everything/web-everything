---
kind: story
size: 2
status: open
scope: ["we:scripts/codex-direct-task.mjs"]
dateOpened: "2026-12-01"
tags: []
---

# Red-team follow-ups [live-reproduced, coverage-or-style] from web-everything/web-everything#7745 (head bfbe4a391)

Filed mechanically by the red-team gate: the post-accept red team on web-everything/web-everything#7745 (reviewed head `bfbe4a3917f2639a2733b18a64e055568440d5fc`) found these, Claude's re-check confirmed them, and the setting `redTeam.confirmedBreaks` files their class as a follow-up card instead of blocking the PR:

1. `we:scripts/codex-direct-task.mjs:1035` — (edge-case, degraded) Successful synchronous gates write an incorrectly empty stderr log
   - Scenario: Run a synchronous gate through defaultExecFn with a child that writes 'gate green' to stdout, 'important warning' to stderr, and exits 0. The new gate log records stdout but leaves its stderr section empty because execFileSync returns only stdout. Programmatic codexDirectTask calls without gateExecFn use this synchronous path. The evidence log should preserve stderr, including admission diagnostics, on successful executions too.
   - Class: live-reproduced (basis: A real subprocess reproduced the missing stderr. Filesystem writes were intercepted in memory; the equivalent asynchronous probe preserved the warning in its log.)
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
