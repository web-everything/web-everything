---
kind: story
size: 2
status: open
scope: ["we:scripts/operations/canonical-audit-gate.mjs"]
dateOpened: "2026-11-30"
tags: []
---

# Red-team follow-ups [correctness-in-normal-use] from web-everything/web-everything#7688 (head 8136afeb5)

Filed mechanically by the red-team gate: the post-accept red team on web-everything/web-everything#7688 (reviewed head `8136afeb5658c4a4c998e57c35e2b40a94844717`) found these, Claude's re-check confirmed them, and the setting `redTeam.confirmedBreaks` files their class as a follow-up card instead of blocking the PR:

1. `we:scripts/operations/canonical-audit-gate.mjs:83` — (edge-case, degraded) Missing audit ledger leaves empty branches in the re-audit loop
   - Scenario: With valid settings, an absent audit-record file, and a head whose net diff is empty, opening a PR returns canonical-audit-missing and instructs the caller to run codex-audit. The new standalone empty-diff check refuses that audit without creating a record, so retrying preflight repeats the same instruction indefinitely. The empty-net-diff check should run before ledger loading and return terminal rebuild advice regardless of whether a ledger exists.
   - Class: correctness-in-normal-use (basis: Reproduced against the actual gate and audit entry points using injected missing-file and empty-diff responses. With the ledger absent, the gate invoked only rev-parse and returned canonical-audit-missing; with an existing empty ledger, identical Git responses returned empty-net-diff. The audit retry returned 3 and appended no record.)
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
