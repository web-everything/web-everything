---
kind: story
size: 2
status: open
scope: ["we:conformance-vectors/__tests__/input-family.fixture.ts"]
dateOpened: "2026-12-31"
tags: []
---

# Red-team follow-ups [live-reproduced, coverage-or-style] from web-everything/web-everything#8250 (head 3787fe715)

Filed mechanically by the red-team gate: the post-accept red team on web-everything/web-everything#8250 (reviewed head `3787fe71551438ce04eee736879bdebe027222ac`) found these, Claude's re-check confirmed them, and the setting `redTeam.confirmedBreaks` files their class as a follow-up card instead of blocking the PR:

1. `we:conformance-vectors/__tests__/input-family.fixture.ts:262` — (edge-case, degraded) The early-year fix also accepts year zero, which HTML date inputs reject.
   - Scenario: Render a date-field with value='0000-01-01'. The changed wellFormed parser returns true, so taken preserves that value without warning. HTML date values require a positive year; under DT-2 the field should instead be empty and warn the developer. The same regression affects datetime-local values such as '0000-01-01T12:00'.
   - Class: live-reproduced (basis: Executed the committed date-parser functions in memory with only TypeScript annotations removed. Both year-zero inputs returned true. Replacing the new setters with the previous Date.UTC calculation made the date input return false. The taken branch preserves any value accepted by wellFormed.)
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
