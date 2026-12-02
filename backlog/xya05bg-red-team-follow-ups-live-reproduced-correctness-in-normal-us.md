---
kind: story
size: 2
status: open
scope: ["we:scripts/conveyor/main-ci-red-io.mjs"]
dateOpened: "2026-12-01"
tags: []
---

# Red-team follow-ups [live-reproduced, correctness-in-normal-use] from web-everything/web-everything#7753 (head baab83f92)

Filed mechanically by the red-team gate: the post-accept red team on web-everything/web-everything#7753 (reviewed head `baab83f929cc7a4da5aa691a24f116eda1bad3d4`) found these, Claude's re-check confirmed them, and the setting `redTeam.confirmedBreaks` files their class as a follow-up card instead of blocking the PR:

1. `we:scripts/conveyor/main-ci-red-io.mjs:142` — (edge-case, degraded) An inconclusive rerun retry erases previously recorded findings
   - Scenario: Run 2 fails with two distinct annotations and receives a flake rerun, recording two findings and findingsTotal: 2. When attempt 2 finishes as skipped, probeMainCiRuns returns empty jobs and tests. The inconclusive-rerun retry replaces the existing ledger row with findings: 'none', dropping findingsTotal and any truncation metadata. Preserve the original failure evidence when retrying the same unresolved run without new evidence.
   - Class: live-reproduced (basis: Executed the actual producer, classifier, planner and IO code with injected GitHub responses and an in-memory filesystem. Observed the first reservation retain two findings and the retry replace them with 'none'; no concurrency or attacker assumptions.)
   - Also class: correctness-in-normal-use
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
