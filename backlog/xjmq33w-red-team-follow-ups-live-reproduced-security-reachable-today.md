---
kind: story
size: 2
status: open
scope: ["we:scripts/conveyor/orphan-fix-round.mjs"]
dateOpened: "2026-11-29"
tags: []
---

# Red-team follow-ups [live-reproduced, security-reachable-today] from web-everything/web-everything#7601 (head 5ea5e36e4)

Filed mechanically by the red-team gate: the post-accept red team on web-everything/web-everything#7601 (reviewed head `5ea5e36e4ccd6b1643a2252593cbc86c0509025f`) found these, Claude's re-check confirmed them, and the setting `redTeam.confirmedBreaks` files their class as a follow-up card instead of blocking the PR:

1. `we:scripts/conveyor/orphan-fix-round.mjs:443` — (security, degraded) Ledger failures publish private filesystem diagnostics in public PR comments
   - Scenario: For an eligible orphan PR, let opening its ledger fail with EACCES containing an absolute local path. The catch embeds the raw error message in the escalation reason, which reaches postComment unchanged. The probe captured a comment containing /Users/operator/private-project and an injected escape character. Public comments should contain a generic failure category or validated error code; detailed diagnostics should remain local.
   - Class: live-reproduced (basis: Evaluated the checked-out guard source in memory with dependency and I/O stubs because the full import lacked markdown-it. Injected an EACCES ledger-read failure and captured the actual runOrphanFixRoundPass postComment body. Both the private path and control character survived. No files or GitHub state were changed.)
   - Also class: security-reachable-today
   - Security class: security-reachable-today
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
