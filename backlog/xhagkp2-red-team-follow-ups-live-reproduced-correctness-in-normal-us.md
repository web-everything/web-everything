---
kind: story
size: 2
status: open
scope: ["we:src/_data/blocks/master-detail.json"]
dateOpened: "2026-12-24"
tags: []
---

# Red-team follow-ups [live-reproduced, correctness-in-normal-use] from web-everything/web-everything#7965 (head 1105b9430)

Filed mechanically by the red-team gate: the post-accept red team on web-everything/web-everything#7965 (reviewed head `1105b94308c55d9f83f125f58f65dbd2fb772523`) found these, Claude's re-check confirmed them, and the setting `redTeam.confirmedBreaks` files their class as a follow-up card instead of blocking the PR:

1. `we:src/_data/blocks/master-detail.json:20` — (failing-input, degraded) The new tag removes the coordinator declaration from generated CEM metadata.
   - Scenario: Project the updated master-detail entry through we:scripts/gen-cem.mjs. Its sole declaration becomes DetailPanelElement, while its exports remain MasterDetailBehavior and registerMasterDetail. MasterDetailBehavior now points to a missing declaration, and DetailPanelElement has no export. The manifest should preserve the coordinator declaration and correctly declare and export the new element.
   - Class: live-reproduced (basis: A read-only probe executed the generator's unchanged cemModule projection on the updated JSON and an in-memory pre-change entry. The coordinator declaration exists before the change and disappears afterward; the new element is absent from exports.)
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
