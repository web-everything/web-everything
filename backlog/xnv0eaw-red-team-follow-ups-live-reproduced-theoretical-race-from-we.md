---
kind: story
size: 2
status: open
scope: ["we:scripts/lib/gh-ci-log.mjs"]
dateOpened: "2026-11-30"
tags: []
---

# Red-team follow-ups [live-reproduced, theoretical-race] from web-everything/web-everything#7715 (head 95eea0812)

Filed mechanically by the red-team gate: the post-accept red team on web-everything/web-everything#7715 (reviewed head `95eea0812e5f15a6e3e108c38d402c20144c3a4d`) found these, Claude's re-check confirmed them, and the setting `redTeam.confirmedBreaks` files their class as a follow-up card instead of blocking the PR:

1. `we:scripts/lib/gh-ci-log.mjs:25` — (failing-input, degraded) Shared-backoff rate-limit errors are classified as other.
   - Scenario: Pass the error constructed by we:gh-throttle.mjs throwIfBlocked: its message and stderr contain budgetBlockedMessage({resource:'core', until:'2026-11-30T15:00:00.000Z'}), and its budgetBlocked property identifies the exhausted budget. ciLogReadFailureKind returns 'other' because the wrapper's rate-limit message lacks an HTTP status marker. It should return 'rate-limited', preserving the known cause of the unreadable log.
   - Class: live-reproduced (basis: Directly reproduced with the exported budgetBlockedMessage and ciLogReadFailureKind functions using the production wrapper's error shape. The production execFileSyncThrottled path throws this shape when shared backoff blocks a request.)
   - Also class: theoretical-race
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
