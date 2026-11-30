---
kind: story
size: 2
status: open
scope: ["we:scripts/lib/tree-watchdog.mjs"]
dateOpened: "2026-11-30"
tags: []
---

# Red-team follow-ups [live-reproduced, coverage-or-style] from web-everything/web-everything#7701 (head 95aa9b427)

Filed mechanically by the red-team gate: the post-accept red team on web-everything/web-everything#7701 (reviewed head `95aa9b427f56d2f365c03ed82fd0d0786999585b`) found these, Claude's re-check confirmed them, and the setting `redTeam.confirmedBreaks` files their class as a follow-up card instead of blocking the PR:

1. `we:scripts/lib/tree-watchdog.mjs:42` — (edge-case, degraded) Denied signal delivery is still reported as a completed, verified kill
   - Scenario: Provide a readable root-and-child process listing while every kill call throws EPERM. killProcessTree swallows both errors, and fireTreeKill stores completion with no unverified flag. After settlement, treeKillUnverified() returns false, allowing verify-lane to announce that it killed the tree despite unsuccessful signal delivery. This contradicts the added requirement that an incomplete kill remain unverified.
   - Class: live-reproduced (basis: A read-only worker probe exercised the real fireTreeKill and killProcessTree implementations with injected EPERM signal failures. The settled public accessor returned false; no host processes were signalled.)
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
