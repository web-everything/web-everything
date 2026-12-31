---
kind: story
size: 2
status: open
scope: ["we:conformance-vectors/__tests__/pagination.fixture.ts", "we:conformance-vectors/__tests__/radio-group.fixture.ts"]
dateOpened: "2026-12-30"
tags: []
---

# Red-team follow-ups [coverage-or-style] from web-everything/web-everything#8232 (head 797c0ba19)

Filed mechanically by the red-team gate: the post-accept red team on web-everything/web-everything#8232 (reviewed head `797c0ba19e764c3db0a407fe249199d59593ca77`) found these, Claude's re-check confirmed them, and the setting `redTeam.confirmedBreaks` files their class as a follow-up card instead of blocking the PR:

1. `we:conformance-vectors/__tests__/pagination.fixture.ts:243` — (edge-case, degraded) Pagination model drops unrelated query keys beginning with a question mark.
   - Scenario: Use address '/orders?keep=1&?page=8&page=3' with param='page' and request the previous page, 2. Executing the model's URL function returns '/orders?keep=1&page=2', dropping the unrelated '?page' entry. URLSearchParams strips a leading question mark from each separately parsed fragment, incorrectly turning '?page' into 'page'. Parsing the complete query preserves '?page=8'; only the actual 'page' entry should change.
   - Class: coverage-or-style (basis: Reproduced by executing the changed URL function in Node and comparing its output with the browser-compatible URL API. This affects the test model; the new vectors do not exercise question marks in parameter names.)
   - Claude's re-check: demonstrated break
2. `we:conformance-vectors/__tests__/radio-group.fixture.ts:391` — (edge-case, degraded) Radio model traverses the input order after displaying a different grouped order.
   - Scenario: Extend 'group-in-two-pieces' with Tab followed by ArrowDown. Its options are Lemon in Citrus, Banana ungrouped, then Orange in Citrus. The model displays Lemon, Orange, Banana, but its arrow handler selects Banana after Lemon. It should select Orange, the next displayed choice. The existing case checks only the list, allowing this keyboard-order mismatch to pass.
   - Class: coverage-or-style (basis: Reproduced by executing the fixture's list and arrow functions with this option sequence. The radio runtime is not implemented in this PR; the demonstrated defect is in the model and the missing combined grouping-and-keyboard case.)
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
