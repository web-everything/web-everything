---
kind: story
size: 2
status: open
scope: ["we:src/plateau/types/decisions/index.ts"]
dateOpened: "2026-12-24"
tags: []
---

# Red-team follow-ups [correctness-in-normal-use] from plateauapp/plateau-app#311 (head 17b47a4d1)

Filed mechanically by the red-team gate: the post-accept red team on plateauapp/plateau-app#311 (reviewed head `17b47a4d1c9cf6be46b136e43e367540251d7d2e`) found these, Claude's re-check confirmed them, and the setting `redTeam.confirmedBreaks` files their class as a follow-up card instead of blocking the PR:

1. `we:src/plateau/types/decisions/index.ts:42` — (edge-case, degraded) An edited Waiting view hides the warning even when it excludes pending decisions
   - Scenario: On a phone below 960px, open /decisions with both proposed and ratified decisions. Choose “Copy this view”, then edit the waiting read’s Status filter to include only ratified decisions. The displayed copy excludes pending decisions, but the unconditional leadsWithMark flag still hides the page warning because its view ID remains waiting. The warning should remain visible whenever the active copy no longer shows the complete waiting list.
   - Class: correctness-in-normal-use (basis: The existing copy editor permits changing Status filters, and documentView renders that copy under the original view ID. The new suppression condition checks only the view ID and static leadsWithMark flag, without checking the active document or its filters.)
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
