---
kind: story
size: 2
status: open
scope: ["we:scripts/operations/review-extra-seats.mjs"]
dateOpened: "2026-12-31"
tags: []
---

# Red-team follow-ups [live-reproduced, attacker-same-user] from web-everything/web-everything#8220 (head 145d3ad93)

Filed mechanically by the red-team gate: the post-accept red team on web-everything/web-everything#8220 (reviewed head `145d3ad938484931d96f883e0ef46549ee10bdf6`) found these, Claude's re-check confirmed them, and the setting `redTeam.confirmedBreaks` files their class as a follow-up card instead of blocking the PR:

1. `we:scripts/operations/review-extra-seats.mjs:1771` — (edge-case, degraded) Resume publishes one direction of conflicting confirmation flags
   - Scenario: Supply a completed exact-head row with findingsCount 1, confirmedMissCount 1, foldedVerdict 'changes', and a finding carrying confirmed false, confirmedByRecheck true, and recheckOutcome 'confirmed'. The publisher rejects this row through publishableEvidence, but resumeRedTeam passes its asymmetric conflictingBreakFlags check, drops confirmed false, and posts a confirmed finding. Both directions of disagreement should hold the evidence for a person without publishing or recording misses.
   - Class: live-reproduced (basis: An isolated in-memory probe executed the repository's resume, rendering, and effect functions with mocked I/O and unrelated dependencies. For the same finding, publishableEvidence returned false, conflictingBreakFlags returned false, and resume returned status 'resumed' with one comment posted.)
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
