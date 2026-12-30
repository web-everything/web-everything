---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:src/plateau/types/sessions/views.ts", "we:src/plateau/types/changes/opens.test.ts", "we:src/plateau/types/alerts/moves.ts", "we:src/plateau/types/alerts/moves.test.ts", "we:src/plateau/types/changes/moves.test.ts", "we:src/plateau/types/alerts/views.ts", "we:src/plateau/types/services/moves.test.ts", "we:src/plateau/types/sessions/__tests__/views.test.mjs", "we:src/plateau/types/alerts/__tests__/moves.test.mjs", "we:src/plateau/types/alerts/__tests__/views.test.mjs"]
dateOpened: "2026-12-30"
tags: []
---

# Prevention — Carry session IDs through chart data and add a required regression test with duplicate names and distinct… (from plateauapp/plateau-app#403 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this PR's latest advisory review named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:src/plateau/types/sessions/views.ts:291` — Carry session IDs through chart data and add a required regression test with duplicate names and distinct turn histories.
2. `we:src/plateau/types/changes/opens.test.ts:37` — Make exact displayed-count and record-membership comparisons part of the required figure-navigation tests, using fixtures with different group sizes.
3. `we:src/plateau/types/alerts/moves.ts:14` — Add required table-driven tests for linked-change suppression and a named 'collapses reports of the same problem' test asserting exact action membership.
4. `we:src/plateau/types/alerts/moves.test.ts:20` — Add a required parameterized contract test asserting the three-action maximum across all four move producers.
5. `we:src/plateau/types/changes/moves.test.ts:58` — Register a written title for the change in the test, assert it shows with hosted false and is absent from `said` and `ask` with hosted true. As a gate for the class: a mutation check over the option flags of each we:src/plateau/types/alerts/moves.ts that requires a named test to fail when a flag is ignored.
6. `we:src/plateau/types/alerts/moves.ts:14` — Add cases to we:alerts/moves.test.ts that register a held change, an actively held one and a stuck idle one, then assert which alerts ask. As a gate: require branch coverage of each types/*/moves.ts by the we:src/plateau/types/alerts/moves.test.ts beside it.
7. `we:src/plateau/types/alerts/views.ts:266` — Make `part` and `old` required arguments of the moves functions, so that the type check refuses a page that leaves them out, and add one drawn test per page with a late hosted delivery.
8. `we:src/plateau/types/changes/opens.test.ts:33` — Extend those named tests to compare each count with its resolved list length, using multiple repositories, dates, and plan memberships.
9. `we:src/plateau/types/alerts/moves.ts:13` — Add deterministic tests with linked-change fixtures and duplicate problem identities, asserting the exact returned moves.
10. `we:src/plateau/types/services/moves.test.ts:20` — Add a deterministic four-action fixture and exact length assertion to each page's existing move tests.
11. `we:src/plateau/types/changes/moves.test.ts:57` — Give the fixture a distinctive x-title and assert that no returned move field contains it when hosted is true.
12. `we:src/plateau/types/sessions/views.ts:293` — Retain sessionId through chart selection and add a deterministic duplicate-name regression test asserting the exact linked session IDs.
13. `we:src/plateau/types/changes/opens.test.ts:33` — Extend the named tests to compare each count with its destination's exact record identities using multiple repositories, days, and plan classifications.
14. `we:src/plateau/types/alerts/moves.test.ts:20` — Add deterministic fixtures for linked change states and duplicate problem keys, asserting the exact resulting moves.
15. `we:src/plateau/types/alerts/moves.test.ts:20` — Add a parameterized contract test covering all four move generators with more than three eligible records.

Idempotency key (do not edit): approval-prevention-key:plateauapp/plateau-app#403@6e95bcdac87e3699124a66d99b868e97e511e966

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
