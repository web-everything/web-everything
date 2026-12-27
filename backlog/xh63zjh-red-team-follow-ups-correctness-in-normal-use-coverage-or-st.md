---
kind: story
size: 2
status: open
scope: ["we:src/_includes/block-descriptions/input-family.njk", "we:conformance-vectors/__tests__/input-family.fixture.ts"]
dateOpened: "2026-12-26"
tags: []
---

# Red-team follow-ups [correctness-in-normal-use, coverage-or-style, live-reproduced] from web-everything/web-everything#8121 (head ada078635)

Filed mechanically by the red-team gate: the post-accept red team on web-everything/web-everything#8121 (reviewed head `ada078635b851af881ef5664fe8ae37fa1d1f1e9`) found these, Claude's re-check confirmed them, and the setting `redTeam.confirmedBreaks` files their class as a follow-up card instead of blocking the PR:

1. `we:src/_includes/block-descriptions/input-family.njk:21` — (edge-case, degraded) IN-7 requires preserving focus even when the field becomes disabled
   - Scenario: Render a text field, focus it, type 'ada', then change disabled to true. IN-7 requires focus to stay for any attribute change, while IN-8 requires native disabled behavior, which removes focus. The new model retains focused='field'. Exempt native state transitions such as disabling from the unconditional preservation requirement.
   - Class: correctness-in-normal-use (basis: Ordinary dynamic disabling makes the published requirements conflict. A direct Node probe also confirmed that the new model preserves focus after disabling; no browser implementation was exercised.)
   - Also class: coverage-or-style
   - Claude's re-check: demonstrated break
2. `we:conformance-vectors/__tests__/input-family.fixture.ts` — (failing-input, degraded) Small decimal steps round back to zero in the number-field model
   - Scenario: Render a number field with min='0', value='0', step='0.0000001', then press more. Direct execution returns value=0 and typed='0', while emitting input and change. It should return 0.0000001. Number conversion represents the step as '1e-7', so decimals(step) returns zero and toFixed rounds away the entire increment.
   - Class: live-reproduced (basis: Reproduced by directly importing and executing the newly added runVector function under Node. The failure affects the logic model; no production runtime binding was tested.)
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
