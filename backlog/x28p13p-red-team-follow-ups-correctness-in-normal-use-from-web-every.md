---
kind: story
size: 2
status: open
scope: ["we:scripts/codex-direct-task.mjs"]
dateOpened: "2026-12-29"
tags: []
---

# Red-team follow-ups [correctness-in-normal-use] from web-everything/web-everything#8158 (head 030923905)

Filed mechanically by the red-team gate: the post-accept red team on web-everything/web-everything#8158 (reviewed head `030923905fcdcdaa486201eb1834df777a32d60b`) found these, Claude's re-check confirmed them, and the setting `redTeam.confirmedBreaks` files their class as a follow-up card instead of blocking the PR:

1. `we:scripts/codex-direct-task.mjs:1158` — (edge-case, degraded) Removing SSH_AUTH_SOCK disables agent-authenticated remote test routing
   - Scenario: Run a direct build where the configured remote test runner authenticates exclusively through SSH_AUTH_SOCK, with no usable private key on disk or configured IdentityAgent. When the builder invokes heavy-admission for an affected test, this change removes the socket from its environment. The remote discovery SSH command cannot authenticate, marks the runner ssh-unreachable, and falls back to local execution. The configured remote test route should remain usable while web search and connected apps are disabled.
   - Class: correctness-in-normal-use (basis: The changed spawn unconditionally removes SSH_AUTH_SOCK. we:scripts/readiness/remote-target.mjs uses BatchMode SSH and skips unsuccessful connections; we:remote-exec.mjs inherits the invoking environment and explicitly preserves SSH_AUTH_SOCK for presync. This finding requires agent-only runner authentication. It is source-supported, not live-reproduced: the review sandbox blocked access to the existing SSH agent.)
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
