---
kind: story
size: 2
status: open
scope: ["we:scripts/lane-pool.mjs"]
dateOpened: "2026-12-21"
tags: []
---

# Red-team follow-ups [correctness-in-normal-use, attacker-same-user] from web-everything/web-everything#7823 (head 4a99007f7)

Filed mechanically by the red-team gate: the post-accept red team on web-everything/web-everything#7823 (reviewed head `4a99007f70d045f3fc32ac930a2f47a6bb6884db`) found these, Claude's re-check confirmed them, and the setting `redTeam.confirmedBreaks` files their class as a follow-up card instead of blocking the PR:

1. `we:scripts/lane-pool.mjs:2826` — (edge-case, broken) A symlinked lane bypasses the new explicit self-acquire refusal.
   - Scenario: Let /pool/web-everything/lane-3 symlink to /volumes/work/lane-3, containing a healthy, unleased checkout. From that checkout, run acquire --lane=3 --origin=https://github.com/web-everything/web-everything.git --branch=main --no-install with LANE_POOL_ROOT=/pool. launchLane is true, but ownLaneNumber returns null because the physical cwd is outside the pool. The explicit claim follows the symlink and can reset the launching checkout. It should refuse before claiming or modifying that checkout.
   - Class: correctness-in-normal-use (basis: Established by code trace, not run. The self-lane check compares the physical cwd with the resolved pool directory but does not resolve the individual lane entry. A symlinked lane therefore yields no self-lane match, and no later guard on the explicit claim path rejects it. A clean, pushed launching checkout can then be switched to the integration branch; dirty or unproven work is still protected without force. It assumes a symlinked lane layout, which is uncommon. The explicit self-acquire was also honored before this change, so this is a gap in the new refusal rather than a regression.)
   - Also class: attacker-same-user
   - Claude's re-check: demonstrated break

Operator ruling (chalbert via judge PR-EXIT-JUDGE-7823-R14-2026-12-21 under R1035 delegation): carded. Reason: reproduced, but main behaves the same and no lane in our pools is a symlink; dirty and unpushed work is still refused; not a security weakening; follow-up card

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
