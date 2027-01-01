---
kind: story
size: 2
status: open
scope: ["we:scripts/ci/workflow-commands.mjs"]
dateOpened: "2027-01-01"
tags: []
---

# Red-team follow-ups [live-reproduced, attacker-same-user] from web-everything/web-everything#8303 (head 7b3550240)

Filed mechanically by the red-team gate: the post-accept red team on web-everything/web-everything#8303 (reviewed head `7b35502404a985e4dab5a61b0f8b28e90be08a54`) found these, Claude's re-check confirmed them, and the setting `redTeam.confirmedBreaks` files their class as a follow-up card instead of blocking the PR:

1. `we:scripts/ci/workflow-commands.mjs:12` — (edge-case, degraded) Continued comment lines accumulate quadratically many unnecessary parse candidates and exhaust memory.
   - Scenario: Pass 1,000 repetitions of '# note ' followed by one backslash and LF, then 'echo done' (9,009 bytes). In a Node worker with a 128 MiB heap limit, workflowCommands terminates with ERR_WORKER_OUT_OF_MEMORY. The previous line reader completes immediately under the same limit. Each comment retains every preceding interpretation, and lines stores their increasingly long concatenations. These standalone comments should produce no commands with bounded memory use.
   - Class: live-reproduced (basis: Observed the worker memory failure directly. An unrestricted 400-line probe also reached approximately 164 MiB RSS. The crash reproduction uses an explicit 128 MiB worker limit; no production CI crash was observed.)
   - Also class: attacker-same-user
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
