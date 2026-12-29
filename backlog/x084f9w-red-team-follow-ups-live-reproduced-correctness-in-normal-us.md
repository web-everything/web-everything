---
kind: story
size: 2
status: open
scope: ["we:scripts/operations/cli-adapter.mjs"]
dateOpened: "2026-12-29"
tags: []
---

# Red-team follow-ups [live-reproduced, correctness-in-normal-use] from web-everything/web-everything#8163 (head c9126beec)

Filed mechanically by the red-team gate: the post-accept red team on web-everything/web-everything#8163 (reviewed head `c9126beecb53509efafd7a02e9a22e615038e767`) found these, Claude's re-check confirmed them, and the setting `redTeam.confirmedBreaks` files their class as a follow-up card instead of blocking the PR:

1. `we:scripts/operations/cli-adapter.mjs:1273` — (edge-case, degraded) An earlier parallel seat failure discards Claude’s quota refusal
   - Scenario: Start a parallel review with Codex correctness and Claude security. Let Codex correctness throw a connection error while Claude security throws a recognized weekly-limit error. The batch settles, but processing the first seat throws before Claude’s refusal reaches claudeHold.refused. saveRemainingSeats records telemetry and discards the failed Claude seat. No hold exists, so subsequent fresh reviews restart every seat and repeat the spend and label churn. Record recognized quota refusals from all settled batch results before propagating an earlier seat’s failure.
   - Class: live-reproduced (basis: A read-only Node probe evaluated the checked-out driveRun body with the real engine and runJudgeBatch, using in-memory judge and hold seams. Two fresh runs each started Codex correctness, Claude security and Codex simplicity, then exited with zero recorded Claude refusals. With the Codex crash removed, the identical Claude response recorded one refusal and stopped as waiting-provider.)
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
