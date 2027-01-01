---
kind: story
size: 2
status: open
scope: ["we:conformance-vectors/__tests__/record-list.fixture.ts"]
dateOpened: "2026-12-31"
tags: []
---

# Red-team follow-ups [coverage-or-style] from web-everything/web-everything#8292 (head aa5c5c581)

Filed mechanically by the red-team gate: the post-accept red team on web-everything/web-everything#8292 (reviewed head `aa5c5c58126bb3bae3ade489cef9bd7cfc853e98`) found these, Claude's re-check confirmed them, and the setting `redTeam.confirmedBreaks` files their class as a follow-up card instead of blocking the PR:

1. `we:conformance-vectors/__tests__/record-list.fixture.ts:438` — (edge-case, degraded) The list model suppresses the empty state when more is explicitly zero.
   - Scenario: Run render-list with list='items', records=0, entries=[], and attributes={label:'Tasks', empty:'No tasks', more:'0'}. The new model returns emptyTimes=0 and saysNothingThere=false; omitting more returns 1 and true. RL-7 requires empty wording when nothing is listed or omitted. Suppression should depend on a positive or unreadable count, rather than attribute presence, and the suite needs this zero-count case.
   - Class: coverage-or-style (basis: Reproduced by executing the new runList function in memory using Node. This demonstrates an incorrect test oracle and an uncovered boundary; no component runtime failure is claimed.)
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
