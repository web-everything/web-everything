---
kind: story
size: 2
status: open
scope: ["we:scripts/__tests__/deploy-security.test.mjs"]
dateOpened: "2026-12-26"
tags: []
---

# Red-team follow-ups [live-reproduced, coverage-or-style] from web-everything/web-everything#8107 (head 439a4f140)

Filed mechanically by the red-team gate: the post-accept red team on web-everything/web-everything#8107 (reviewed head `439a4f1405c4f4aa9a37c87db49ec18e7c6f7724`) found these, Claude's re-check confirmed them, and the setting `redTeam.confirmedBreaks` files their class as a follow-up card instead of blocking the PR:

1. `we:scripts/__tests__/deploy-security.test.mjs:1109` — (edge-case, degraded) Placeholder validation rejects explicitly specified workflow names equal to '?'.
   - Scenario: Name an upstream workflow '?' and configure a downstream workflow with on.workflow_run.workflows: ['?'] and types: ['completed']. Record those exact values in RIGHTS. rightsDiff returns no differences, but the new assertion fails because textsIn(triggers) includes filter values as well as placeholder keys. The guard should accept this explicitly specified workflow name while rejecting unnamed events and filters.
   - Class: live-reproduced (basis: A read-only Node probe executed the actual added guard callback extracted from the test file. Existing RIGHTS entries passed; the matching workflow_run declaration produced an empty rightsDiff but failed the guard. The full Vitest suite was unavailable because dependencies were absent.)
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
