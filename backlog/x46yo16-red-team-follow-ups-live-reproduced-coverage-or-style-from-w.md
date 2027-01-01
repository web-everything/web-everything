---
kind: story
size: 2
status: open
scope: ["we:conformance-vectors/__tests__/record-list.fixture.ts"]
dateOpened: "2027-01-01"
tags: []
---

# Red-team follow-ups [live-reproduced, coverage-or-style] from web-everything/web-everything#8331 (head e4ad6e414)

Filed mechanically by the red-team gate: the post-accept red team on web-everything/web-everything#8331 (reviewed head `e4ad6e414b28511e839856ec7b841bad75de4f7e`) found these, Claude's re-check confirmed them, and the setting `redTeam.confirmedBreaks` files their class as a follow-up card instead of blocking the PR:

1. `we:conformance-vectors/__tests__/record-list.fixture.ts:1460` — (failing-input, degraded) The reference parser rejects valid ISO timestamps containing milliseconds.
   - Scenario: At the fixed clock, render a tile with value='29' and as-of='2027-01-01T11:56:00.000Z'. momentOf returns null, causing the model to mark the age unreadable. It should report four minutes ago, exactly as for the equivalent timestamp without '.000'. This also affects forecast.likely values produced by Date.toISOString().
   - Class: live-reproduced (basis: A read-only Node probe executed the source parser with TypeScript annotations removed: the timestamp without milliseconds returned 1798804560000; the equivalent timestamp with milliseconds returned null. This finding concerns the conformance reference model.)
   - Also class: coverage-or-style
   - Claude's re-check: demonstrated break
2. `we:conformance-vectors/__tests__/record-list.fixture.ts:1675` — (failing-input, degraded) Row annotations also replace unrelated fields whose text equals end.
   - Scenario: Render a row with title='29', note='29', end='29', bound='at-least' and over='P14D'. The model replaces every piece equal to end, producing the bound and span three times, including around the title and note. The title and note should remain unchanged; only end should receive the bound and span.
   - Class: live-reproduced (basis: A read-only Node probe executed the source replacement expression with the parts produced for this input. It returned three annotated figures instead of two unchanged text pieces followed by one annotated figure. This finding concerns the conformance reference model.)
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
