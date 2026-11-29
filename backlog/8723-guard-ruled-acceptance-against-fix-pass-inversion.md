---
bornAs: xh7s9k2
kind: story
status: open
size: 3
dateOpened: "2026-11-29"
tags: [agent-workflow, testing]
---

# Guard ruled acceptance against fix-pass inversion

PR #7564's S1.1 fix passes changed the named acceptance tests and soak scenario to assert the opposite of the ruled behavior. Passing tests then concealed the original dispatch stall. Add a deterministic build-wrapper gate that binds acceptance case IDs, quoted test names and expected outcomes before a build or repair runs.

## Acceptance

- Record each acceptance case's named test and expected outcome in the build input; reject missing cases before PR handback.
- Park a repair that edits Tier-1 named tests, flips their expected outcome, drops a case, or changes a soak break's `fixPresent` without a matching amended, re-ruled prep. Route the conflict and exact before/after evidence to the orchestrator.
- Exercise allowed implementation-only fixes, missing tests, renamed tests, inverted outcomes, changed markers, unreadable prep and an explicitly re-ruled amendment with deterministic fixtures.
- Unknown or incomplete mappings fail closed with an operator-visible explanation; they never count as delivered acceptance.

## Scope

The build/fix wrapper and acceptance evidence mapping. This card does not amend S1.1's ruled one-advisory behavior or authorize any review-label write.
