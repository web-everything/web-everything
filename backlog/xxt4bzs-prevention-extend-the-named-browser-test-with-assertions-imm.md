---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:src/_includes/block-descriptions/router-example/route-view.mjs", "we:src/_includes/block-descriptions/router-example/account-change.mjs", "we:tests/interaction/fixtures/change-in-place.mjs", "we:src/_includes/block-descriptions/router-example/__tests__/route-view.test.mjs", "we:src/_includes/block-descriptions/router-example/__tests__/account-change.test.mjs", "we:tests/interaction/fixtures/__tests__/change-in-place.test.mjs"]
dateOpened: "2026-12-26"
tags: []
---

# Prevention — Extend the named browser test with assertions immediately after the component navigates and befor… (from web-everything/web-everything#8084 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this PR's latest advisory review named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:
1. `we:src/_includes/block-descriptions/router-example/route-view.mjs:275` — Extend the named browser test with assertions immediately after the component navigates and before the destination guard resolves; require that test in the browser-test gate.
2. `we:src/_includes/block-descriptions/router-example/account-change.mjs:44` — Add a named case to we:tests/interaction/router-example.spec.ts that appends a node to body between two accountChanged() calls and asserts exactly one draft, for the first account. Pair it with an explicit flag in empty().
3. `we:tests/interaction/fixtures/change-in-place.mjs:55` — Add deterministic browser tests for cancellation without a successor and supersession with a successor, asserting document replacement versus continued use of the existing document; this work is already identified in backlog A1.
4. `we:src/_includes/block-descriptions/router-example/route-view.mjs` — Add a bounded browser regression test that repeatedly reparents at route-change and asserts termination and a reported error, as contemplated by backlog A3.

Already tracked on open cards (recorded there as "Also raised by", not refiled): finding 2 → #5473, finding 4 → #5473, finding 8 → #5473, finding 5 → #5360.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#8084@9164c96b1e7e3355753034a1a832b0c106ad1e35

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
