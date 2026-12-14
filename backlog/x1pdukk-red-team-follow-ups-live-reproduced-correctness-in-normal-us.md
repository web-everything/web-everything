---
kind: story
size: 2
status: open
scope: ["we:scripts/verify-lane.mjs"]
dateOpened: "2026-12-14"
tags: []
---

# Red-team follow-ups [live-reproduced, correctness-in-normal-use] from web-everything/web-everything#7844 (head d1e48cef9)

Filed mechanically by the red-team gate: the post-accept red team on web-everything/web-everything#7844 (reviewed head `d1e48cef972e2e91a6e9a80cbb6b6272a84af1da`) found these, Claude's re-check confirmed them, and the setting `redTeam.confirmedBreaks` files their class as a follow-up card instead of blocking the PR:

1. `we:scripts/verify-lane.mjs:174` — (failing-input, degraded) The new status alias is blocked in dispatched agent sessions.
   - Scenario: With dispatchKind set to build, invoke node we:scripts/verify-lane.mjs status --json through the Bash guard. The production guard denies it as a direct verification run, while the identical command using check is allowed. SANCTIONED_VERIFY_LANE_QUERY in we:scripts/guard-bash.mjs omits status. Add the alias to that allowance so dispatched sessions can obtain the advertised read-only verdict.
   - Class: live-reproduced (basis: Executed production decide() and dispatchedAgentVerificationReason(): check --json returned null (allowed), while status --json returned the mechanically-dispatched-agent denial for dispatchKind build.)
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
