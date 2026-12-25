---
kind: story
size: 2
status: open
scope: ["we:scripts/run-tests.mjs"]
dateOpened: "2026-12-24"
tags: []
---

# Red-team follow-ups [live-reproduced, correctness-in-normal-use] from plateauapp/plateau-app#325 (head 174dd254d)

Filed mechanically by the red-team gate: the post-accept red team on plateauapp/plateau-app#325 (reviewed head `174dd254db425bf369a46b02b37e0a577fa34844`) found these, Claude's re-check confirmed them, and the setting `redTeam.confirmedBreaks` files their class as a follow-up card instead of blocking the PR:

1. `we:scripts/run-tests.mjs:21` — (edge-case, degraded) The close handler overwrites exit 127 after a launch error.
   - Scenario: If ~/.config/run-routing/run exists but is not executable, spawn emits error EACCES and then close with code -13. The error handler sets exitCode to 127, but the close handler overwrites it, producing shell status 243. Failed launches should retain the explicitly intended and tested status 127.
   - Class: live-reproduced (basis: Read-only probes with real Node child processes reproduced EACCES followed by close(-13) and shell status 243 using the launcher's handlers. Executing the launcher source in a VM with real spawn also reproduced ENOENT followed by close(-2), overwriting 127.)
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
