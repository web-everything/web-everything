---
kind: story
size: 2
status: open
scope: ["we:conformance-vectors/__tests__/detail-panel.fixture.ts"]
dateOpened: "2026-12-25"
tags: []
---

# Red-team follow-ups [coverage-or-style] from web-everything/web-everything#8039 (head ba9a29c7c)

Filed mechanically by the red-team gate: the post-accept red team on web-everything/web-everything#8039 (reviewed head `ba9a29c7cc19e3eeec2d99333072fef85d39b85f`) found these, Claude's re-check confirmed them, and the setting `redTeam.confirmedBreaks` files their class as a follow-up card instead of blocking the PR:

1. `we:conformance-vectors/__tests__/detail-panel.fixture.ts:689` — (edge-case, degraded) The read-ahead exception also excuses a disabled reload.
   - Scenario: Prepend choose('1') before choose('2') in api/methods-and-row-refresh/reload, then run with fault 'reloadDead' and kind { readsNextAhead: true }. Direct execution returns 'not-run', hiding readAgain=[] and saysFailed=false. The exception checks read counts and signals without restricting the vector ID or checking saysFailed. This reload must fail; the contract permits this exception only for api/load-lifecycle/abort-every-older-read.
   - Class: coverage-or-style (basis: Reproduced through the exported runVector function using the shipped reload vector with one additional row selection. This demonstrates a false exemption in the test model; no production panel failure was established.)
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
