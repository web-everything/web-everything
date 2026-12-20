---
kind: story
size: 2
status: open
scope: ["we:plugs/webvalidation/ValidityMergeField.ts"]
dateOpened: "2026-12-20"
tags: []
---

# Red-team follow-ups [correctness-in-normal-use] from frontier-ui/frontierui#66 (head f7a8bf7d9)

Filed mechanically by the red-team gate: the post-accept red team on frontier-ui/frontierui#66 (reviewed head `f7a8bf7d9d044f41e9822c765bbb3fb847afe924`) found these, Claude's re-check confirmed them, and the setting `redTeam.confirmedBreaks` files their class as a follow-up card instead of blocking the PR:

1. `we:plugs/webvalidation/ValidityMergeField.ts:313` — (edge-case, degraded) Cloning an initialized field duplicates its generated error-message ID
   - Scenario: Mount a field containing an input, then call setSource('manual', {state:'invalid', message:'First error'}). Append a second field created with first.cloneNode(true), then call second.setSource('manual', {state:'invalid', message:'Second error'}). Both message spans retain the first field's generated ID, and both inputs reference that ID through aria-describedby. The second input consequently references the first field's error instead of its own. Generated message IDs and their references should be distinct for the cloned field.
   - Class: correctness-in-normal-use (basis: cloneNode(true) copies the generated span ID and aria-describedby attribute. The new instance receives a fresh private field ID, but this branch preserves the copied message ID, making the collision deterministic when cloning initialized fields for repeated form rows. Established by source inspection; browser execution was unavailable because dependencies are absent.)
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
