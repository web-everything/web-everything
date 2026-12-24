---
kind: story
size: 2
status: open
scope: ["we:conformance-vectors/__tests__/query-refresh.fixture.ts"]
dateOpened: "2026-12-24"
tags: []
---

# Red-team follow-ups [live-reproduced, coverage-or-style] from web-everything/web-everything#7967 (head 4fccde9c8)

Filed mechanically by the red-team gate: the post-accept red team on web-everything/web-everything#7967 (reviewed head `4fccde9c8fb3011bed4835ef61d6f88ff61aabdf`) found these, Claude's re-check confirmed them, and the setting `redTeam.confirmedBreaks` files their class as a follow-up card instead of blocking the PR:

1. `we:conformance-vectors/__tests__/query-refresh.fixture.ts:208` — (edge-case, degraded) The fixture silently loses manual responses scheduled at fractional seconds.
   - Scenario: Run pause/refresh-by-hand with no fault and options answersAfter: 0.5, leaving handWithin at 5. It returns amount: 100 instead of 120. quiet/refresh-by-hand-says-its-result likewise returns announced: 0 and announcedResult: null instead of one success. A half-second response satisfies the documented timing bounds, but tick advances by whole seconds and handDueAt === now never matches the fractional deadline. The response should be processed before the final observation.
   - Class: live-reproduced (basis: Reproduced both failures by directly executing runVector under Node. This affects the test model; no real-page driver was exercised.)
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
