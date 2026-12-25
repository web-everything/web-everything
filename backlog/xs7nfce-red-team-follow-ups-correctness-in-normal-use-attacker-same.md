---
kind: story
size: 2
status: open
scope: ["we:scripts/lib/trim-log.mjs"]
dateOpened: "2026-12-25"
tags: []
---

# Red-team follow-ups [correctness-in-normal-use, attacker-same-user] from web-everything/web-everything#8069 (head 4ed1cdbd0)

Filed mechanically by the red-team gate: the post-accept red team on web-everything/web-everything#8069 (reviewed head `4ed1cdbd040d5dac005e10d97069a14ac2e98cf8`) found these, Claude's re-check confirmed them, and the setting `redTeam.confirmedBreaks` files their class as a follow-up card instead of blocking the PR:

1. `we:scripts/lib/trim-log.mjs:17` — (edge-case, degraded) Trimming through verify-lane silently broadens private log permissions.
   - Scenario: With umask 022, an existing remote-fallbacks.jsonl larger than 512 KiB and mode 0600 becomes mode 0644 when recordLocalSlotFallback triggers trimming. The temporary file uses default creation permissions, and rename replaces the private inode. The previous writer preserved its mode. Trimming should preserve the existing log's restrictive permissions; otherwise its contents become readable by other users wherever parent directories permit traversal.
   - Class: correctness-in-normal-use (basis: Invoked the actual trimLog helper with filesystem mutations intercepted by an in-memory filesystem. A 540000-byte log changed from mode 0600 to 0644 and shrank to 262143 bytes under umask 022. This is deterministic and requires no concurrency or attacker-controlled input.)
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
