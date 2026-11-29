---
kind: story
size: 2
status: open
scope: ["we:scripts/readiness/remote-exec.mjs"]
dateOpened: "2026-11-29"
tags: []
---

# Red-team follow-ups [correctness-in-normal-use] from web-everything/web-everything#7572 (head 7d55721b3)

Filed mechanically by the red-team gate: the post-accept red team on web-everything/web-everything#7572 (reviewed head `7d55721b3ac81371736f886751db3b4f1c3ecfc2`) found these, Claude's re-check confirmed them, and the setting `redTeam.confirmedBreaks` files their class as a follow-up card instead of blocking the PR:

1. `we:scripts/readiness/remote-exec.mjs:1841` — (failing-input, degraded) The new readiness probe drops caller-supplied SSH connection options
   - Scenario: Call main with host:'mesa-01', argv:['npm','run','check:standards'], sshOptions:['-p','2222','-i','/keys/runner'], and healthy injected readTelemetry, where the runner requires that port or identity. main forwards targetExec but omits sshOptions from runWithRemoteDecision. The newly mandatory default-target probe therefore uses the default SSH connection, rejects the reachable runner, and falls back locally before dispatch. Previously dispatch received these options through runRemote. Forward options.sshOptions so readiness checks the same connection that dispatch uses.
   - Class: correctness-in-normal-use (basis: A read-only Node probe executed the real main with its admission boundary instrumented and the real pickRemoteTarget using an injected transport requiring port 2222. The probe received only the default SSH options, selected no target, and main returned the local stub's code 7. Calling the same picker with the supplied options selected mesa-01. No live SSH was attempted; the failure requires a runner needing caller-supplied connection options.)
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
