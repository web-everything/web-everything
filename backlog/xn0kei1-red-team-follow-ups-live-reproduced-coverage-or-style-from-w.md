---
kind: story
size: 2
status: open
scope: ["we:conformance-vectors/__tests__/detail-panel.fixture.ts"]
dateOpened: "2026-12-24"
tags: []
---

# Red-team follow-ups [live-reproduced, coverage-or-style] from web-everything/web-everything#7986 (head b831718c8)

Filed mechanically by the red-team gate: the post-accept red team on web-everything/web-everything#7986 (reviewed head `b831718c80c1b7d94490f773be4b10df5b7de65d`) found these, Claude's re-check confirmed them, and the setting `redTeam.confirmedBreaks` files their class as a follow-up card instead of blocking the PR:

1. `we:conformance-vectors/__tests__/detail-panel.fixture.ts:286` — (edge-case, degraded) Reselecting the linked record's row skips the required history reset
   - Scenario: Render at width 1400, choose row 2, follow its link to record 3, choose row 3 with Enter, then press Back. The new same-record branch returns before clearing link-added history, so the model shows record 2 and its address. DP-4 requires choosing a row to clear those steps, so Back should show the list with no record in the address. The added reselect history case misses this because it follows no record link first.
   - Class: live-reproduced (basis: Executed this sequence directly through runVector and observed shown and addressRecord both equal 2 instead of null. Controls at width 390 and selecting a different row at width 1400 both returned null. All 158 existing cases passed. This reproduces a defect in the conformance fixture; it does not establish a runtime implementation defect.)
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
