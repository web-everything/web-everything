---
kind: story
size: 2
status: open
scope: ["we:scripts/lib/card-queue-check.mjs"]
dateOpened: "2027-01-02"
tags: []
---

# Red-team follow-ups [live-reproduced, coverage-or-style] from web-everything/web-everything#8378 (head b1f3b0e1a)

Filed mechanically by the red-team gate: the post-accept red team on web-everything/web-everything#8378 (reviewed head `b1f3b0e1af0a904dbef5a125b39781aa9dbac59c`) found these, Claude's re-check confirmed them, and the setting `redTeam.confirmedBreaks` files their class as a follow-up card instead of blocking the PR:

1. `we:scripts/lib/card-queue-check.mjs:49` — (edge-case, degraded) The line-number search skips the first occurrence of the reported credential rule.
   - Scenario: Pass we:backlog/x1abcde-credential-check.md containing eight lines: ghp\_ followed by 24 lowercase a characters; ordinary prose; sk- followed by 20 lowercase b characters; ordinary prose; ghp_ followed by 24 lowercase a characters; then three ordinary prose lines. cardQueueFinding reports github-token on line 5, although line 1 already triggers github-token. Prefix results change from github-token to sk-token and back to github-token, violating the binary search's monotonicity assumption. The diagnostic should identify line 1.
   - Class: live-reproduced (basis: A read-only Node probe executed the actual cardQueueFinding and credentialContentFinding functions and observed line 5 with the stated prefix-rule sequence. Only unused decision-render dependencies were stubbed; credential scanning was unchanged.)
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
