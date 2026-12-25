---
kind: story
size: 2
status: open
scope: ["we:conformance-vectors/__tests__/live-region-status.fixture.ts"]
dateOpened: "2026-12-25"
tags: []
---

# Red-team follow-ups [live-reproduced, coverage-or-style] from web-everything/web-everything#8065 (head 794340920)

Filed mechanically by the red-team gate: the post-accept red team on web-everything/web-everything#8065 (reviewed head `794340920c4b50b74abf45c82711e1b5307a5682`) found these, Claude's re-check confirmed them, and the setting `redTeam.confirmedBreaks` files their class as a follow-up card instead of blocking the PR:

1. `we:conformance-vectors/__tests__/live-region-status.fixture.ts:179` — (edge-case, degraded) The conformance model erases an active pause when an error empties the queue.
   - Scenario: With pauseMs=1000, send count '3 results' and commit 'Old drop' tagged 'old' at 0 ms; retract 'old' at 500 ms; send error 'Offline' tagged 'net' at 600 ms; send commit 'Milk dropped' tagged 'new' at 800 ms. The model writes the count at 150 ms, the error at 750 ms, and the new commit at 950 ms. The error is the first error during the established pause and should restart it until 1750 ms. Instead, the empty-queue return clears the pause before applying that rule.
   - Class: live-reproduced (basis: Executed the exported announce function with this sequence. Moving the new commit to 700 ms produces the expected 1750 ms write, confirming that queue emptiness causes the discrepancy. This reproduces a test-model defect; no production runtime was exercised.)
   - Also class: coverage-or-style
   - Claude's re-check: demonstrated break
2. `we:conformance-vectors/__tests__/live-region-status.fixture.ts:76` — (failing-input, degraded) Internal string tags collide with valid explicit tags and silently remove unrelated messages.
   - Scenario: With pauseMs=1000, send an untagged count '3 results' and then a commit 'Milk dropped' whose tag is exactly ' text', both at 0 ms. The model writes only 'Milk dropped' at 150 ms because the explicit tag matches its synthetic tag for untagged text. These messages have independent identities: it should write '3 results' at 150 ms and retain the commit for 1150 ms. The synthetic ' move' tag likewise lets an explicitly tagged commit remove an unrelated untagged move.
   - Class: live-reproduced (basis: Executed both collision sequences against announce. A control using commit tag 'drop' retains both messages. The contract reserves neither string and says explicitly tagged messages do not affect untagged messages. The observed defect is confined to the new conformance model.)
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
