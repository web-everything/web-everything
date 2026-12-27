---
kind: story
size: 2
status: open
scope: ["we:conformance-vectors/__tests__/input-family.fixture.ts", "we:conformance-vectors/__tests__/notification.fixture.ts"]
dateOpened: "2026-12-27"
tags: []
---

# Red-team follow-ups [coverage-or-style] from web-everything/web-everything#8121 (head 895fbfa85)

Filed mechanically by the red-team gate: the post-accept red team on web-everything/web-everything#8121 (reviewed head `895fbfa8576bb5ae5a36799056ec8a0727654a6a`) found these, Claude's re-check confirmed them, and the setting `redTeam.confirmedBreaks` files their class as a follow-up card instead of blocking the PR:

1. `we:conformance-vectors/__tests__/input-family.fixture.ts:51` — (failing-input, degraded) The numeric model rounds small steps to zero.
   - Scenario: Change decimals-of-the-step to step='0.0000001', retaining min='0', value='0' and three presses of more. The model returns value 0 and typed '0', while emitting three input/change pairs. IN-11 requires advancing to 0.0000003. String(0.0000001) becomes '1e-7', so decimals() returns zero and stepBy rounds every increment away.
   - Class: coverage-or-style (basis: Reproduced by executing the fixture with the modified vector; all 31 existing cases pass. The demonstrated defect concerns the test model, with no runtime implementation failure established.)
   - Claude's re-check: demonstrated break
2. `we:conformance-vectors/__tests__/notification.fixture.ts` — (edge-case, degraded) Generated notification ids can overwrite explicitly identified notifications.
   - Scenario: In the existing ids vector, change the second notification's explicit id from 'two' to 'made-2'. The third show, which supplies no id, generates 'made-2' and updates the second notification instead of creating another. After dismissing the first notification, shown is ['Three'] instead of ['Two','Three']; returned nevertheless labels the colliding id 'new'. Generated ids should avoid ids already shown or waiting.
   - Class: coverage-or-style (basis: Reproduced by executing the modified ids vector; all 30 existing cases pass. This demonstrates an incorrect uniqueness oracle in the test fixture, without establishing a runtime implementation defect.)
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
