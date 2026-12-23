---
kind: story
size: 2
status: open
scope: ["we:scripts/lib/judge-spawn.mjs"]
dateOpened: "2026-12-23"
tags: []
---

# Red-team follow-ups [correctness-in-normal-use, coverage-or-style] from web-everything/web-everything#7938 (head 1d179e8c6)

Filed mechanically by the red-team gate: the post-accept red team on web-everything/web-everything#7938 (reviewed head `1d179e8c6dc2f9dbd2f307db0af23ddf354857ca`) found these, Claude's re-check confirmed them, and the setting `redTeam.confirmedBreaks` files their class as a follow-up card instead of blocking the PR:

1. `we:scripts/lib/judge-spawn.mjs:144` — (edge-case, degraded) The clean-state fingerprint misses permission changes on tracked directories and files.
   - Scenario: Save and check a clean tree whose src directory has mode 0755. Start e1, change src to 0700, end e1, then run back without restoring that permission. Git does not restore directory permissions, and both modes satisfy find's owner-permission predicate, so back reports CLEAN and permits e2 with the leftover mode. Similarly, tracked files changed from 0644 to 0600 are invisible. Permission-sensitive subsequent tests can therefore receive contaminated input. The check should refuse until the saved permissions are restored.
   - Class: correctness-in-normal-use (basis: The read-only predicate probe confirmed that both directory modes are omitted from the fingerprint; Git records the directory as a tree without its filesystem permissions. This follows directly from the state and back paths. No filesystem mutation or end-to-end reproduction was performed.)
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
