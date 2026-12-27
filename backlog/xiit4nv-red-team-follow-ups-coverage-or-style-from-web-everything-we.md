---
kind: story
size: 2
status: open
scope: ["we:conformance-vectors/__tests__/tooltip.fixture.ts", "we:conformance-vectors/__tests__/dialog.fixture.ts"]
dateOpened: "2026-12-27"
tags: []
---

# Red-team follow-ups [coverage-or-style] from web-everything/web-everything#8138 (head 342c7b89d)

Filed mechanically by the red-team gate: the post-accept red team on web-everything/web-everything#8138 (reviewed head `342c7b89deda5b7167d2966cf9def4c64c16d749`) found these, Claude's re-check confirmed them, and the setting `redTeam.confirmedBreaks` files their class as a follow-up card instead of blocking the PR:

1. `we:conformance-vectors/__tests__/tooltip.fixture.ts` — (edge-case, degraded) Tooltip model removes the page's description when its text matches the tooltip.
   - Scenario: Render control save with description 'Saves the draft' and a tooltip containing identical words, then remove save. A Node probe returns described.save as an empty list. The harness requires retaining the page's description on the detached control, so it should return ['Saves the draft']. Cleanup filters by text equality and removes both descriptions.
   - Class: coverage-or-style (basis: Reproduced directly through runVector. This affects the reference model on an uncovered input; no browser implementation failure is established.)
   - Claude's re-check: demonstrated break
2. `we:conformance-vectors/__tests__/dialog.fixture.ts` — (edge-case, degraded) Dialog model shares returnValue between separate dialogs.
   - Scenario: Render first and second dialogs, give second a method=dialog form button valued 'second-value', open first, open second, and press that button. A Node probe returns returnValue='second-value' while first remains open. The harness defines this observation as first.returnValue, which should remain empty; only second.returnValue should change.
   - Class: coverage-or-style (basis: Reproduced directly through runVector using supported render-second and form-button steps. The reference model uses one shared returnValue variable; existing vectors do not exercise a form in the second dialog. No browser implementation failure is established.)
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
