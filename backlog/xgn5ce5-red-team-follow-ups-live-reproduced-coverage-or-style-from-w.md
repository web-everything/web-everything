---
kind: story
size: 2
status: open
scope: ["we:conformance-vectors/__tests__/detail-panel.fixture.ts"]
dateOpened: "2026-12-25"
tags: []
---

# Red-team follow-ups [live-reproduced, coverage-or-style] from web-everything/web-everything#8008 (head 8efff0bdf)

Filed mechanically by the red-team gate: the post-accept red team on web-everything/web-everything#8008 (reviewed head `8efff0bdff0d455874fe4f30c1dce6b80ebd9333`) found these, Claude's re-check confirmed them, and the setting `redTeam.confirmedBreaks` files their class as a follow-up card instead of blocking the PR:

1. `we:conformance-vectors/__tests__/detail-panel.fixture.ts:708` — (failing-input, degraded) Own defaults incorrectly replace the harness’s configured example thresholds
   - Scenario: Run the unchanged middle-room-in-a-wide-window vector with no fault and kind.ownWidths set to pane 700.5, drawer 700—the defaults already used by the new regression. The model returns pane instead of the expected drawer at 900px. The harness contract configures 960px/700px thresholds except for render steps with own, so this case must remain a drawer regardless of implementation defaults. Four existing vectors falsely fail with this input. Preserve the configured example thresholds outside own probes.
   - Class: live-reproduced (basis: Reproduced through read-only Node imports of the suite and runVector. The unchanged vector returned pane; explicitly supplying the contract’s 960px/700px properties returned drawer. Running the full suite with these ownWidths produced four mismatching vectors.)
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
