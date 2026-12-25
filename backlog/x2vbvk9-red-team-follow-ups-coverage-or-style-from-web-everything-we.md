---
kind: story
size: 2
status: open
scope: ["we:conformance-vectors/__tests__/detail-panel.fixture.ts"]
dateOpened: "2026-12-25"
tags: []
---

# Red-team follow-ups [coverage-or-style] from web-everything/web-everything#8039 (head 7d53529ae)

Filed mechanically by the red-team gate: the post-accept red team on web-everything/web-everything#8039 (reviewed head `7d53529aea118f82b62d032305d6173f203a186d`) found these, Claude's re-check confirmed them, and the setting `redTeam.confirmedBreaks` files their class as a follow-up card instead of blocking the PR:

1. `we:conformance-vectors/__tests__/detail-panel.fixture.ts:687` — (edge-case, degraded) The read-ahead exemption suppresses a broken reload outside its intended lifecycle case.
   - Scenario: Take api/methods-and-row-refresh/reload and insert choose('1') before its choose('2'), giving: render at 390, choose 1, choose 2, reading failing, call reload. Run with fault 'reloadDead' and kind {readsNextAhead:true}. The fixture returns 'not-run', hiding both missing readAgain ['2'] and saysFailed false. Without read-ahead, the same faulty sequence exposes both failures. The contract grants this additional exemption only to abort-every-older-read; this reload sequence should remain graded and fail. The skip condition checks any readAgain expectation, while absent abortedReads and liveReads
   - Class: coverage-or-style (basis: Reproduced with direct Node assertions against the checked-out fixture and the shipped reload vector with one preceding choose step. This is a conformance-model coverage defect; no production runtime failure is claimed.)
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
