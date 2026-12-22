---
kind: story
size: 2
status: open
scope: ["we:scripts/lib/archive-retention.mjs"]
dateOpened: "2026-12-21"
tags: []
---

# Red-team follow-ups [live-reproduced, attacker-same-user] from web-everything/web-everything#7898 (head d675a39e9)

Filed mechanically by the red-team gate: the post-accept red team on web-everything/web-everything#7898 (reviewed head `d675a39e9e8ea855fae34699e667c6a75f5f7539`) found these, Claude's re-check confirmed them, and the setting `redTeam.confirmedBreaks` files their class as a follow-up card instead of blocking the PR:

1. `we:scripts/lib/archive-retention.mjs:117` — (security, degraded) Filesystem Unicode conversion bypasses destination redaction
   - Scenario: Call archiveRetention with tool: {}, a capturing emit callback, and env containing WE_PLATFORM_PREFERENCES_FILE: 'we:package.json' and WE_ARCHIVE_DRIVE_ROOT: '/missing-private-archive-\ud800', where \ud800 is an unpaired surrogate. Validation accepts the destination, but Node converts the surrogate to U+FFFD for filesystem access. Both result.errors and the emitted daemon event expose "ENOENT: no such file or directory, lstat '/missing-private-archive-�'" because neither registered secret matches that encoding. The filesystem form should also be redacted, or the input rejected without exposing th
   - Class: live-reproduced (basis: A read-only Node probe executed archiveRetention and captured its emitted event. Both error strings contained the complete filesystem destination and lacked [archive-drive]; no filesystem operations were mocked.)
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
