---
kind: story
size: 2
status: open
scope: ["we:src/_data/blocks/master-detail.json"]
dateOpened: "2026-12-24"
tags: []
---

# Red-team follow-ups [live-reproduced, correctness-in-normal-use] from web-everything/web-everything#7965 (head 8d3d9a312)

Filed mechanically by the red-team gate: the post-accept red team on web-everything/web-everything#7965 (reviewed head `8d3d9a312135a43719a1b96fe444b9f40ee0cad4`) found these, Claude's re-check confirmed them, and the setting `redTeam.confirmedBreaks` files their class as a follow-up card instead of blocking the PR:

1. `we:src/_data/blocks/master-detail.json:20` — (failing-input, degraded) The new tag removes the coordinator declaration from generated CEM while retaining its export.
   - Scenario: Run gen:cem with this metadata. The master-detail module's sole declaration becomes DetailPanelElement, but its MasterDetailBehavior export still references MasterDetailBehavior in that module. Manifest consumers resolving the existing coordinator export can no longer find its declaration. The generated manifest should preserve the coordinator declaration alongside the panel declaration and provide matching export references.
   - Class: live-reproduced (basis: Executed the existing generator with filesystem writes intercepted in memory and unrelated component-token resolution stubbed. Its generated master-detail module contained only DetailPanelElement and a dangling MasterDetailBehavior export; the committed manifest retains the MasterDetailBehavior declaration.)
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
