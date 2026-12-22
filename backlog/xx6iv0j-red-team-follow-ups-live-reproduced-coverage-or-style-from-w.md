---
kind: story
size: 2
status: open
scope: ["we:scripts/readiness/forge-telemetry.mjs"]
dateOpened: "2026-12-22"
tags: []
---

# Red-team follow-ups [live-reproduced, coverage-or-style] from web-everything/web-everything#7911 (head df6554f24)

Filed mechanically by the red-team gate: the post-accept red team on web-everything/web-everything#7911 (reviewed head `df6554f24639b091ac9b3f0b2de3794b10e72913`) found these, Claude's re-check confirmed them, and the setting `redTeam.confirmedBreaks` files their class as a follow-up card instead of blocking the PR:

1. `we:scripts/readiness/forge-telemetry.mjs:21` — (edge-case, degraded) Oversized telemetry replies are still classified as Forge unreachable.
   - Scenario: A responding remote command writes 65,537 stdout bytes. Node's execFile rejects with code ERR_CHILD_PROCESS_STDIO_MAXBUFFER. The new classification sets answered=false, so checkRemoteHealth reports forge-unreachable instead of telemetry-unreadable, despite receiving an oversized reply.
   - Class: live-reproduced (basis: A read-only probe used readForgeTelemetry with the real execFile adapter and a local child writing exactly 65,537 bytes. It returned message=forge-unreachable, transport=false and answered=false; the health-check branch maps those flags to forge-unreachable.)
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
