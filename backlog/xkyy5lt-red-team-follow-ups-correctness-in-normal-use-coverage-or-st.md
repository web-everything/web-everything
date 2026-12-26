---
kind: story
size: 2
status: open
scope: ["we:.github/workflows/deploy.yml"]
dateOpened: "2026-12-25"
tags: []
---

# Red-team follow-ups [correctness-in-normal-use, coverage-or-style] from plateauapp/plateau-app#350 (head e28a89c6d)

Filed mechanically by the red-team gate: the post-accept red team on plateauapp/plateau-app#350 (reviewed head `e28a89c6dfadf99b204a5285e961b6c66aca7c16`) found these, Claude's re-check confirmed them, and the setting `redTeam.confirmedBreaks` files their class as a follow-up card instead of blocking the PR:

1. `we:.github/workflows/deploy.yml:316` — (edge-case, degraded) The Access checks omit the endpoints that receive live-data records.
   - Scenario: Set ACCESS_TEAM_HOST and exempt exactly the paths checked by the workflow, leaving /__plateau/live/capacity behind sign-in. Every gate and lock probe can pass, and the smoke publish succeeds through the exempt /__wip/publish path. However, we:tools/live-adapters/send.mjs posts capacity records to /__plateau/live/capacity, which returns 302 instead of accepting them. The same omission affects plan, reviews and schedule. The lock check should require 401 without credentials from each configured kind endpoint, so missing exemptions fail deployment.
   - Class: correctness-in-normal-use (basis: A read-only probe using the actual Worker gate behind an in-memory exact-path sign-in front reproduced all eight expected lock responses while the capacity delivery returned 302. The sender's kind-specific URLs and production LIVE_KINDS are checked-in code. This assumes exact-path Access exemptions; no production Access configuration was inspected or changed.)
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
