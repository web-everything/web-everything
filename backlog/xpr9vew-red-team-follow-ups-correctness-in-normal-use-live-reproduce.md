---
kind: story
size: 2
status: open
scope: ["we:src/_includes/block-descriptions/input-family.njk", "we:conformance-vectors/__tests__/input-family.fixture.ts"]
dateOpened: "2026-12-26"
tags: []
---

# Red-team follow-ups [correctness-in-normal-use, live-reproduced, coverage-or-style] from web-everything/web-everything#8121 (head 280c0fff3)

Filed mechanically by the red-team gate: the post-accept red team on web-everything/web-everything#8121 (reviewed head `280c0fff3652eedf56f91220d0b8f82039266d2f`) found these, Claude's re-check confirmed them, and the setting `redTeam.confirmedBreaks` files their class as a follow-up card instead of blocking the PR:

1. `we:src/_includes/block-descriptions/input-family.njk:21` — (edge-case, degraded) IN-7 requires preserving focus when disabling a focused field, contradicting IN-8.
   - Scenario: Focus a text field, type 'ada', then set disabled. IN-7 requires the focus to stay because it covers any attribute change; IN-8 requires native disabled behavior, which disallows focus. The new model preserves focused='field' after this sequence. IN-7 needs an explicit exception for attribute changes whose native behavior prevents preservation.
   - Class: correctness-in-normal-use (basis: The conflicting requirements are adjacent rules introduced by this PR. Disabling a focused field is an ordinary interaction; the model result was observed directly, but browser behavior was not exercised.)
   - Claude's re-check: demonstrated break
2. `we:conformance-vectors/__tests__/input-family.fixture.ts:168` — (failing-input, degraded) The number-field model rounds a valid small decimal step to zero.
   - Scenario: Run the model with a number field having min='0', step='0.0000001', value='0', then press 'more'. It returns value=0 and typed='0' while emitting input and change. It should advance to 0.0000001. Number conversion renders the step as '1e-7'; the decimals helper therefore counts zero decimal places, and toFixed(0) discards the increment.
   - Class: live-reproduced (basis: Executed the newly added runVector directly under Node and observed the unchanged zero value and both events. This failure is confined to the test model; no runtime implementation was exercised.)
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
