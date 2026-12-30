---
kind: story
size: 2
status: open
scope: ["we:scripts/readiness/forge-disk-budget.mjs"]
dateOpened: "2026-12-30"
tags: []
---

# Red-team follow-ups [live-reproduced, coverage-or-style] from web-everything/web-everything#8216 (head cbf4466d6)

Filed mechanically by the red-team gate: the post-accept red team on web-everything/web-everything#8216 (reviewed head `cbf4466d6d2b3bddff976f0088866574144279ed`) found these, Claude's re-check confirmed them, and the setting `redTeam.confirmedBreaks` files their class as a follow-up card instead of blocking the PR:

1. `we:scripts/readiness/forge-disk-budget.mjs:116` — (failing-input, degraded) The runtime policy still advertises the deleted disk-budget inspection command.
   - Scenario: Follow we:PUBLIC-CONTENT.md:52 and run node we:scripts/readiness/forge-disk-budget.mjs --json. It now exits 1 with MODULE_NOT_FOUND. The policy still describes this command as configuration inspection that can return a degraded budget with exit 0. Retiring the command should also remove or replace that documented invocation.
   - Class: live-reproduced (basis: Executed the documented command on the checked-out head and observed MODULE_NOT_FOUND. Confirmed we:PUBLIC-CONTENT.md is tracked and retains the reference. No automated caller was found; the demonstrated failure concerns the documented operator command.)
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
