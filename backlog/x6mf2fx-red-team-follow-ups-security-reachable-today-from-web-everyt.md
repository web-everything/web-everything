---
kind: story
size: 2
status: open
scope: ["we:scripts/conveyor/orphan-fix-round.mjs"]
dateOpened: "2026-11-29"
tags: []
---

# Red-team follow-ups [security-reachable-today] from web-everything/web-everything#7601 (head 8e090af3c)

Filed mechanically by the red-team gate: the post-accept red team on web-everything/web-everything#7601 (reviewed head `8e090af3c7738e4095c2ab68f6215939a41f65f8`) found these, Claude's re-check confirmed them, and the setting `redTeam.confirmedBreaks` files their class as a follow-up card instead of blocking the PR:

1. `we:scripts/conveyor/orphan-fix-round.mjs:443` — (security, degraded) Ledger errors expose private local paths in public PR comments
   - Scenario: For an eligible orphan PR, make the ledger open fail with EACCES containing 'we:/Users/operator/private-coordination/ledger.json'. The error becomes attempt.hold, then plan.reason, and is published verbatim by buildOrphanGuardComment. A read-only probe captured both the private path and injected control characters in postComment's body. Publish a generic error category and retain detailed diagnostics locally.
   - Class: security-reachable-today (basis: Reproduced by executing the current guard source with filesystem and lock collaborators injected to avoid writes. Ordinary filesystem permission errors contain absolute paths, and the production comment function publishes the resulting body to the public PR; no attacker-controlled local file is required.)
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
