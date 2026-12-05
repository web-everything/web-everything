---
kind: story
size: 2
status: open
scope: ["we:scripts/conveyor/standing-ruling-mark.mjs"]
dateOpened: "2026-12-05"
tags: []
---

# Red-team follow-ups [attacker-same-user] from web-everything/web-everything#7791 (head d15ca8e68)

Filed mechanically by the red-team gate: the post-accept red team on web-everything/web-everything#7791 (reviewed head `d15ca8e6808a6679b23d8054d6416f210eb7571d`) found these, Claude's re-check confirmed them, and the setting `redTeam.confirmedBreaks` files their class as a follow-up card instead of blocking the PR:

1. `we:scripts/conveyor/standing-ruling-mark.mjs:201` — (edge-case, degraded) Duplicate JSON keys can hide a PARK row and preserve CONTINUE credit.
   - Scenario: Start with a valid review.loop.exit.pr42 CONTINUE row at 2026-11-21 10:00 ET, naming a 40-character lowercase hexadecimal head and repo=web-everything/web-everything. Append {"key":"review.loop.exit.pr42","key":"review.loop.D7","setAt":"2026-11-21 10:01 ET","new":{"value":"PARK"}}. Call exitContinueLedger with pr=42, then exitContinueGrantableAt with createdAt=2026-11-21T15:02:00Z. Observed: JSON.parse keeps the second key, the PARK disappears, and credit.ok is true. The single-key PARK control returns false. Ambiguous duplicate keys should refuse the snapshot instead of allowing credit.
   - Class: attacker-same-user (basis: Reproduced with direct Node calls to the checked-out helpers. Trigger requires crafted local ledger content; ordinary JSON.stringify output has unique keys. These new helpers currently have no production callers.)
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
